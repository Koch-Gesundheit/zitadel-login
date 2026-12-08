import "server-only";

import { getAuthRequest, ServiceConfig } from "@/lib/server/zitadel";

// Fork Koch Gesundheit (Karte E-1954): Unter „Weiter“ steht auf der Anmeldeseite (/loginname) und auf der Seite für den Code
// nach der Einladung (/verify mit invite=true) „Kein Passwort? Link per E-Mail anfordern“, aber nur, wenn die Anmeldung von
// einem Client aus der Variable NO_PASSWORD_LINK_TARGETS kommt (bei uns nur akademie-web). Der Link führt zur Anmeldung per
// Link dieser App, von der Seite für den Code mit der eingegebenen Adresse als `?email=`.
//
// Schalter: NO_PASSWORD_LINK_TARGETS="<clientId>=<https-Ziel>", mehrere Einträge durch Komma getrennt. Leer oder fehlend
// heißt aus: Dann fragt keine Seite zusätzlich bei Zitadel an. Ein Eintrag ohne `=` oder mit einem Ziel, das nicht mit
// https:// beginnt, zählt nicht. Rückweg: Variable leeren und neu ausrollen.

export const NO_PASSWORD_LINK_ENV = "NO_PASSWORD_LINK_TARGETS";

const OIDC_PREFIX = "oidc_";

export function parseNoPasswordLinkTargets(raw: string | undefined): Map<string, string> {
  const targets = new Map<string, string>();

  for (const entry of (raw ?? "").split(",")) {
    const separator = entry.indexOf("=");
    if (separator <= 0) {
      continue;
    }

    const clientId = entry.slice(0, separator).trim();
    const target = entry.slice(separator + 1).trim();
    if (!clientId || !target) {
      continue;
    }

    let url: URL;
    try {
      url = new URL(target);
    } catch {
      continue;
    }

    if (url.protocol !== "https:") {
      continue;
    }

    targets.set(clientId, url.toString());
  }

  return targets;
}

// Die Adresse geht nur mit, wenn sie wie eine E-Mail-Adresse aussieht; ein Benutzername gehört nicht ins Adressfeld der
// Zielseite. URLSearchParams kodiert „+“ als %2B, damit kommt `name+zusatz@…` unverändert an.
export function noPasswordLinkHref(target: string, email?: string): string {
  const url = new URL(target);
  const address = email?.trim();

  if (address && address.includes("@")) {
    url.searchParams.set("email", address);
  }

  return url.toString();
}

export async function getNoPasswordLink({
  serviceConfig,
  requestId,
  email,
  rawTargets = process.env[NO_PASSWORD_LINK_ENV],
}: {
  serviceConfig: ServiceConfig;
  requestId?: string;
  email?: string;
  rawTargets?: string;
}): Promise<string | undefined> {
  const targets = parseNoPasswordLinkTargets(rawTargets);

  // Schalter aus oder keine OIDC-Anmeldung (SAML, Gerät, direkter Aufruf ohne requestId): kein Link, keine Anfrage
  if (!targets.size || !requestId?.startsWith(OIDC_PREFIX)) {
    return undefined;
  }

  let clientId: string | undefined;
  try {
    const { authRequest } = await getAuthRequest({
      serviceConfig,
      authRequestId: requestId.slice(OIDC_PREFIX.length),
    });
    clientId = authRequest?.clientId;
  } catch {
    // Abgelaufene oder unbekannte Anfrage: Die Seite zeigt sich wie bisher, ohne Link
    return undefined;
  }

  const target = clientId ? targets.get(clientId) : undefined;
  if (!target) {
    return undefined;
  }

  return noPasswordLinkHref(target, email);
}
