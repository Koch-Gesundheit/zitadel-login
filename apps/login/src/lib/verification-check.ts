import "server-only";

import crypto from "crypto";
import { cookies } from "next/headers";
import { getFingerprintIdCookie, getOrSetFingerprintId } from "./fingerprint";

// Fork Koch Gesundheit (testkonto-zitadel-1204): Nachweis, dass dieser Browser eben den Code aus der E-Mail bestätigt hat.
// Ein Konto ohne Anmeldeweg darf damit ohne weiteren Code sein erstes Passwort oder seinen ersten Passkey festlegen.
//
// Vorher (Hersteller-Stand Juli 2026): Wert sha256(userId:fingerprintId), Lebensdauer 300 Sekunden nur über das Cookie.
// Zwei Folgen: (1) Wer zwischen Code und „Weiter“ länger als fünf Minuten brauchte, sah „User Verification Check has to be
// done“ und kam nicht weiter (Sanya am 03.12.2026: Code 19:45:43, Klick 19:53). (2) Beide Eingaben stehen dem Browser
// offen, der Wert ließ sich also für jedes Konto ohne Anmeldeweg selbst ausrechnen. Zitadel hat (2) am 15.10.2026 mit
// einem signierten Nachweis geschlossen (Commit 18e0089e3, „generic hmac proof for idp, user verification“), bei fünf
// Minuten.
//
// Jetzt: Wert `v1.<Ablauf in ms>.<HMAC>` mit einem Schlüssel, den nur der Server kennt; der Server prüft Signatur und
// Ablauf selbst, das Cookie lebt gleich lang. 60 Minuten statt fünf: Der Code aus der Mail gilt drei Tage, und eine
// Kundin, die zwischen Code und Passwort kurz etwas anderes tut, soll nicht von vorn anfangen müssen.
export const VERIFICATION_CHECK_COOKIE = "verificationCheck";
export const VERIFICATION_CHECK_MAX_AGE_SECONDS = 60 * 60;

const VERSION = "v1";
const KEY_CONTEXT = "kg-login/verification-check/v1";

export type VerificationCheckResult = "ok" | "missing" | "expired" | "invalid" | "unconfigured";

// Schlüssel nur aus Umgebungswerten des Servers: ein eigener (VERIFICATION_CHECK_SECRET) oder das Token des
// Login-Dienstkontos, das der Server ohnehin hat; davon abgeleitet, damit das Token selbst nie als Schlüssel dient.
export function verificationCheckKey(env: Record<string, string | undefined> = process.env): Buffer | undefined {
  const secret = env.VERIFICATION_CHECK_SECRET || env.ZITADEL_SERVICE_USER_TOKEN || env.SYSTEM_USER_PRIVATE_KEY || undefined;
  if (!secret || secret.length < 16) {
    return undefined;
  }
  return crypto.createHmac("sha256", secret).update(KEY_CONTEXT).digest();
}

function signature(key: Buffer, userId: string, fingerprintId: string, expiresAt: number): string {
  return crypto
    .createHmac("sha256", key)
    .update([VERSION, userId, fingerprintId, String(expiresAt)].join("\n"))
    .digest("base64url");
}

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function createVerificationCheckValue(
  userId: string,
  fingerprintId: string,
  nowMs: number = Date.now(),
  key: Buffer | undefined = verificationCheckKey(),
): string | undefined {
  if (!key || !userId || !fingerprintId) {
    return undefined;
  }
  const expiresAt = nowMs + VERIFICATION_CHECK_MAX_AGE_SECONDS * 1000;
  return `${VERSION}.${expiresAt}.${signature(key, userId, fingerprintId, expiresAt)}`;
}

export function evaluateVerificationCheck(
  value: string | undefined,
  userId: string,
  fingerprintId: string | undefined,
  nowMs: number = Date.now(),
  key: Buffer | undefined = verificationCheckKey(),
): VerificationCheckResult {
  if (!key) {
    return "unconfigured";
  }
  if (!value) {
    return "missing";
  }
  if (!fingerprintId || !userId) {
    return "invalid";
  }
  const parts = value.split(".");
  if (parts.length !== 3 || parts[0] !== VERSION) {
    return "invalid";
  }
  const expiresAt = Number(parts[1]);
  if (!Number.isSafeInteger(expiresAt)) {
    return "invalid";
  }
  if (!sameText(parts[2], signature(key, userId, fingerprintId, expiresAt))) {
    return "invalid";
  }
  // Ein Ablauf weiter in der Zukunft, als der Server je ausstellt, stammt nicht von ihm.
  if (expiresAt - nowMs > VERIFICATION_CHECK_MAX_AGE_SECONDS * 1000 + 60_000) {
    return "invalid";
  }
  if (expiresAt <= nowMs) {
    return "expired";
  }
  return "ok";
}

// Setzt den Nachweis nach einer erfolgreichen Bestätigung (Code aus der Mail oder Registrierung). false heißt: kein
// Schlüssel konfiguriert, der Nachweis fehlt dann, und die Seite bietet einen neuen Code an.
export async function setVerificationCheckCookie(userId: string): Promise<boolean> {
  const fingerprintId = await getOrSetFingerprintId();
  const value = createVerificationCheckValue(userId, fingerprintId);
  if (!value) {
    console.error("User verification check could not be signed: no server secret configured.");
    return false;
  }
  const cookiesList = await cookies();
  await cookiesList.set({
    name: VERIFICATION_CHECK_COOKIE,
    value,
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: VERIFICATION_CHECK_MAX_AGE_SECONDS,
  });
  return true;
}

// Liest den Nachweis für dieses Konto. Nur lesen (keine Cookies setzen), damit die Funktion auch in Seiten läuft.
export async function readVerificationCheck(userId: string): Promise<VerificationCheckResult> {
  const fingerprint = await getFingerprintIdCookie();
  const cookiesList = await cookies();
  const value = cookiesList.get(VERIFICATION_CHECK_COOKIE)?.value;
  const result = evaluateVerificationCheck(value, userId, fingerprint?.value);
  if (result !== "ok") {
    // Nur der Grund, nie Werte (Kennung, Fingerabdruck, Signatur).
    console.warn(`User verification check failed: ${result}.`);
  }
  return result;
}
