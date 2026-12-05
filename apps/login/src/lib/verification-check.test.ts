import crypto from "crypto";
import { cookies } from "next/headers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { getFingerprintIdCookie, getOrSetFingerprintId } from "./fingerprint";
import {
  createVerificationCheckValue,
  evaluateVerificationCheck,
  readVerificationCheck,
  setVerificationCheckCookie,
  VERIFICATION_CHECK_COOKIE,
  VERIFICATION_CHECK_MAX_AGE_SECONDS,
  verificationCheckKey,
} from "./verification-check";

vi.mock("next/headers", () => ({
  cookies: vi.fn(),
}));

vi.mock("./fingerprint", () => ({
  getFingerprintIdCookie: vi.fn(),
  getOrSetFingerprintId: vi.fn(),
}));

// Nur für die Tests: ein fester Schlüssel und Kennungen ohne Bezug zu echten Konten
const GEHEIMNIS = "test-geheimnis-nur-fuer-vitest-0123456789";
const SCHLUESSEL = verificationCheckKey({ VERIFICATION_CHECK_SECRET: GEHEIMNIS })!;
const KONTO = "402655142152785130";
const BROWSER = "5d0c8b9e-0000-4000-8000-000000000001";
const MINUTE = 60_000;
const START = Date.parse("2026-12-03T19:45:43+01:00");

describe("Nachweis nach dem Code aus der Mail", () => {
  test("gilt sofort und bis kurz vor 60 Minuten", () => {
    const wert = createVerificationCheckValue(KONTO, BROWSER, START, SCHLUESSEL);

    expect(evaluateVerificationCheck(wert, KONTO, BROWSER, START, SCHLUESSEL)).toBe("ok");
    expect(evaluateVerificationCheck(wert, KONTO, BROWSER, START + 59 * MINUTE, SCHLUESSEL)).toBe("ok");
  });

  test("Sanyas Fall: Code 19:45:43, Weiter 19:53:00 (7 Minuten 17 Sekunden) geht jetzt durch", () => {
    const wert = createVerificationCheckValue(KONTO, BROWSER, START, SCHLUESSEL);
    const klick = Date.parse("2026-12-03T19:53:00+01:00");

    expect(VERIFICATION_CHECK_MAX_AGE_SECONDS).toBe(3600);
    expect(evaluateVerificationCheck(wert, KONTO, BROWSER, klick, SCHLUESSEL)).toBe("ok");
  });

  test("läuft nach 60 Minuten ab, geprüft auf dem Server und nicht nur über das Cookie", () => {
    const wert = createVerificationCheckValue(KONTO, BROWSER, START, SCHLUESSEL);

    expect(evaluateVerificationCheck(wert, KONTO, BROWSER, START + 60 * MINUTE, SCHLUESSEL)).toBe("expired");
    expect(evaluateVerificationCheck(wert, KONTO, BROWSER, START + 24 * 60 * MINUTE, SCHLUESSEL)).toBe("expired");
  });

  test("gilt nur für dieses Konto", () => {
    const wert = createVerificationCheckValue(KONTO, BROWSER, START, SCHLUESSEL);

    expect(evaluateVerificationCheck(wert, "402655142572289406", BROWSER, START, SCHLUESSEL)).toBe("invalid");
  });

  test("gilt nur in diesem Browser (Fingerabdruck)", () => {
    const wert = createVerificationCheckValue(KONTO, BROWSER, START, SCHLUESSEL);

    expect(evaluateVerificationCheck(wert, KONTO, "5d0c8b9e-0000-4000-8000-000000000002", START, SCHLUESSEL)).toBe(
      "invalid",
    );
    expect(evaluateVerificationCheck(wert, KONTO, undefined, START, SCHLUESSEL)).toBe("invalid");
  });

  test("ein verlängerter Ablauf mit alter Signatur gilt nicht", () => {
    const wert = createVerificationCheckValue(KONTO, BROWSER, START, SCHLUESSEL)!;
    const [version, ablauf, signatur] = wert.split(".");
    // 30 Minuten länger, geprüft nach 61 Minuten: ohne Signatur über den Ablauf ginge das als „ok“ durch
    const verlaengert = `${version}.${Number(ablauf) + 30 * MINUTE}.${signatur}`;

    expect(evaluateVerificationCheck(verlaengert, KONTO, BROWSER, START + 61 * MINUTE, SCHLUESSEL)).toBe("invalid");
  });

  test("eine veränderte Signatur gilt nicht", () => {
    const wert = createVerificationCheckValue(KONTO, BROWSER, START, SCHLUESSEL)!;
    const letztes = wert.at(-1) === "A" ? "B" : "A";

    expect(evaluateVerificationCheck(wert.slice(0, -1) + letztes, KONTO, BROWSER, START, SCHLUESSEL)).toBe("invalid");
  });

  test("der alte, selbst ausrechenbare Wert sha256(Konto:Fingerabdruck) gilt nicht mehr", () => {
    const alterWert = crypto.createHash("sha256").update(`${KONTO}:${BROWSER}`).digest("hex");

    expect(evaluateVerificationCheck(alterWert, KONTO, BROWSER, START, SCHLUESSEL)).toBe("invalid");
  });

  test("ein Wert mit fremdem Schlüssel gilt nicht", () => {
    const fremd = verificationCheckKey({ VERIFICATION_CHECK_SECRET: "ein-anderes-geheimnis-0123456789" })!;
    const wert = createVerificationCheckValue(KONTO, BROWSER, START, fremd);

    expect(evaluateVerificationCheck(wert, KONTO, BROWSER, START, SCHLUESSEL)).toBe("invalid");
  });

  test("ein Ablauf weiter in der Zukunft, als der Server je ausstellt, gilt nicht", () => {
    const wert = createVerificationCheckValue(KONTO, BROWSER, START + 24 * 60 * MINUTE, SCHLUESSEL);

    expect(evaluateVerificationCheck(wert, KONTO, BROWSER, START, SCHLUESSEL)).toBe("invalid");
  });

  test.each([
    ["leer", ""],
    ["ohne Version", "1764787543000.abc"],
    ["fremde Version", "v2.1764787543000.abc"],
    ["Ablauf keine Zahl", "v1.morgen.abc"],
    ["zu viele Teile", "v1.1.2.3"],
  ])("Unsinn wird abgelehnt: %s", (_name, wert) => {
    const ergebnis = evaluateVerificationCheck(wert, KONTO, BROWSER, START, SCHLUESSEL);

    expect(ergebnis === "invalid" || ergebnis === "missing").toBe(true);
  });

  test("ohne Cookie: missing", () => {
    expect(evaluateVerificationCheck(undefined, KONTO, BROWSER, START, SCHLUESSEL)).toBe("missing");
  });
});

describe("Schlüssel", () => {
  test("ohne Geheimnis auf dem Server: kein Schlüssel, kein Wert, Prüfung unconfigured", () => {
    expect(verificationCheckKey({})).toBeUndefined();
    expect(createVerificationCheckValue(KONTO, BROWSER, START, undefined)).toBeUndefined();
    expect(evaluateVerificationCheck("v1.1.abc", KONTO, BROWSER, START, undefined)).toBe("unconfigured");
  });

  test("zu kurze Geheimnisse zählen nicht", () => {
    expect(verificationCheckKey({ VERIFICATION_CHECK_SECRET: "kurz" })).toBeUndefined();
  });

  test("ein eigenes Geheimnis geht vor dem Token des Dienstkontos", () => {
    const eigenes = verificationCheckKey({
      VERIFICATION_CHECK_SECRET: GEHEIMNIS,
      ZITADEL_SERVICE_USER_TOKEN: "token-des-dienstkontos-0123456789",
    });

    expect(eigenes?.equals(SCHLUESSEL)).toBe(true);
  });

  test("das Token des Dienstkontos reicht, dient aber nie selbst als Schlüssel", () => {
    const token = "token-des-dienstkontos-0123456789";
    const schluessel = verificationCheckKey({ ZITADEL_SERVICE_USER_TOKEN: token });

    expect(schluessel).toBeDefined();
    expect(schluessel!.equals(Buffer.from(token))).toBe(false);
    expect(schluessel!.equals(SCHLUESSEL)).toBe(false);
  });
});

describe("Cookie verificationCheck", () => {
  let gesetzt: any[];
  let gelesen: string | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    gesetzt = [];
    gelesen = undefined;
    vi.mocked(cookies).mockResolvedValue({
      set: vi.fn((cookie: any) => gesetzt.push(cookie)),
      get: vi.fn((name: string) => (name === VERIFICATION_CHECK_COOKIE && gelesen ? { name, value: gelesen } : undefined)),
    } as any);
    vi.mocked(getOrSetFingerprintId).mockResolvedValue(BROWSER);
    vi.mocked(getFingerprintIdCookie).mockResolvedValue({ name: "fingerprintId", value: BROWSER } as any);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  test("wird signiert gesetzt: httpOnly, 60 Minuten, an Konto und Browser gebunden", async () => {
    vi.stubEnv("VERIFICATION_CHECK_SECRET", GEHEIMNIS);

    await expect(setVerificationCheckCookie(KONTO)).resolves.toBe(true);

    expect(gesetzt).toHaveLength(1);
    const cookie = gesetzt[0];
    expect(cookie).toMatchObject({
      name: "verificationCheck",
      httpOnly: true,
      path: "/",
      sameSite: "lax",
      maxAge: 3600,
    });
    expect(cookie.value).toMatch(/^v1\.\d{13}\.[A-Za-z0-9_-]{43}$/);
    expect(evaluateVerificationCheck(cookie.value, KONTO, BROWSER, Date.now(), SCHLUESSEL)).toBe("ok");
  });

  test("in der Produktion nur über HTTPS", async () => {
    vi.stubEnv("VERIFICATION_CHECK_SECRET", GEHEIMNIS);
    vi.stubEnv("NODE_ENV", "production");

    await setVerificationCheckCookie(KONTO);

    expect(gesetzt[0].secure).toBe(true);
  });

  test("ohne Geheimnis wird kein Cookie gesetzt, und der Grund steht ohne Werte im Log", async () => {
    vi.stubEnv("VERIFICATION_CHECK_SECRET", "");
    vi.stubEnv("ZITADEL_SERVICE_USER_TOKEN", "");
    vi.stubEnv("SYSTEM_USER_PRIVATE_KEY", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(setVerificationCheckCookie(KONTO)).resolves.toBe(false);

    expect(gesetzt).toHaveLength(0);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).not.toContain(KONTO);
  });

  test("Lesen: frischer Nachweis ok, ohne Cookie missing, ohne Werte im Log", async () => {
    vi.stubEnv("VERIFICATION_CHECK_SECRET", GEHEIMNIS);
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(readVerificationCheck(KONTO)).resolves.toBe("missing");
    gelesen = createVerificationCheckValue(KONTO, BROWSER);
    await expect(readVerificationCheck(KONTO)).resolves.toBe("ok");

    expect(log).toHaveBeenCalledTimes(1);
    const zeile = String(log.mock.calls[0][0]);
    expect(zeile).toBe("User verification check failed: missing.");
    expect(zeile).not.toContain(KONTO);
    expect(zeile).not.toContain(BROWSER);
  });

  test("Lesen setzt nie ein Cookie (die Prüfung läuft auch beim Aufbau von Seiten)", async () => {
    vi.stubEnv("VERIFICATION_CHECK_SECRET", GEHEIMNIS);
    gelesen = createVerificationCheckValue(KONTO, BROWSER);

    await readVerificationCheck(KONTO);

    expect(gesetzt).toHaveLength(0);
    expect(getOrSetFingerprintId).not.toHaveBeenCalled();
  });
});
