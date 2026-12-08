import { beforeEach, describe, expect, test, vi } from "vitest";
import { getNoPasswordLink, noPasswordLinkHref, parseNoPasswordLinkTargets } from "./no-password-link";

const getAuthRequest = vi.fn();

vi.mock("@/lib/server/zitadel", () => ({
  getAuthRequest: (...args: unknown[]) => getAuthRequest(...args),
}));

const AKADEMIE = "380127431534618354";
const ANDERE_APP = "376817434859934535";
const ZIEL = "https://akademie.drsimonekoch.de/login/link/advent-2026";
const SCHALTER_AN = `${AKADEMIE}=${ZIEL}`;
const serviceConfig = { baseUrl: "https://id.example.test" };

describe("parseNoPasswordLinkTargets", () => {
  test("leer oder fehlend heißt aus", () => {
    expect(parseNoPasswordLinkTargets(undefined).size).toBe(0);
    expect(parseNoPasswordLinkTargets("").size).toBe(0);
    expect(parseNoPasswordLinkTargets("   ").size).toBe(0);
  });

  test("liest Client und Ziel, auch mit Leerzeichen und mehreren Einträgen", () => {
    const targets = parseNoPasswordLinkTargets(` ${AKADEMIE} = ${ZIEL} , 123=https://example.test/a?b=c`);

    expect(targets.get(AKADEMIE)).toBe(ZIEL);
    expect(targets.get("123")).toBe("https://example.test/a?b=c");
    expect(targets.size).toBe(2);
  });

  test("Einträge ohne Client, ohne Ziel, ohne https oder kaputt zählen nicht", () => {
    const targets = parseNoPasswordLinkTargets(
      `=${ZIEL},${AKADEMIE}=,${AKADEMIE},1=http://example.test,2=javascript:alert(1),3=keine-adresse`,
    );

    expect(targets.size).toBe(0);
  });
});

describe("noPasswordLinkHref", () => {
  test("ohne Adresse bleibt das Ziel unverändert", () => {
    expect(noPasswordLinkHref(ZIEL)).toBe(ZIEL);
    expect(noPasswordLinkHref(ZIEL, "")).toBe(ZIEL);
  });

  test("hängt die Adresse als ?email= an und kodiert „+“, damit sie unverändert ankommt", () => {
    const href = noPasswordLinkHref(ZIEL, " name+advent@beispiel.de ");

    expect(href).toBe(`${ZIEL}?email=name%2Badvent%40beispiel.de`);
    expect(new URL(href).searchParams.get("email")).toBe("name+advent@beispiel.de");
  });

  test("ein Benutzername ohne @ geht nicht ins Adressfeld", () => {
    expect(noPasswordLinkHref(ZIEL, "benutzername")).toBe(ZIEL);
  });
});

describe("getNoPasswordLink", () => {
  beforeEach(() => {
    getAuthRequest.mockReset();
  });

  test("Schalter aus: kein Link und keine Anfrage an Zitadel", async () => {
    for (const rawTargets of [undefined, "", " "]) {
      expect(await getNoPasswordLink({ serviceConfig, requestId: "oidc_1", rawTargets })).toBeUndefined();
    }
    expect(getAuthRequest).not.toHaveBeenCalled();
  });

  test("Schalter an, Anmeldung aus der Akademie: Link auf die Anmeldung per Link", async () => {
    getAuthRequest.mockResolvedValue({ authRequest: { clientId: AKADEMIE } });

    const href = await getNoPasswordLink({ serviceConfig, requestId: "oidc_V2_abc", rawTargets: SCHALTER_AN });

    expect(href).toBe(ZIEL);
    expect(getAuthRequest).toHaveBeenCalledTimes(1);
    expect(getAuthRequest).toHaveBeenCalledWith({ serviceConfig, authRequestId: "V2_abc" });
  });

  test("Schalter an, Anmeldung aus der Akademie mit Adresse: ?email= hängt dran", async () => {
    getAuthRequest.mockResolvedValue({ authRequest: { clientId: AKADEMIE } });

    const href = await getNoPasswordLink({
      serviceConfig,
      requestId: "oidc_V2_abc",
      email: "gast@beispiel.de",
      rawTargets: SCHALTER_AN,
    });

    expect(href).toBe(`${ZIEL}?email=gast%40beispiel.de`);
  });

  test("Gegenprobe: Anmeldung aus einer anderen App sieht nichts", async () => {
    getAuthRequest.mockResolvedValue({ authRequest: { clientId: ANDERE_APP } });

    expect(await getNoPasswordLink({ serviceConfig, requestId: "oidc_V2_abc", rawTargets: SCHALTER_AN })).toBeUndefined();
  });

  test("ohne requestId, mit SAML- oder Geräte-Anfrage: kein Link und keine Anfrage", async () => {
    for (const requestId of [undefined, "", "saml_1", "device_1", "V2_abc"]) {
      expect(await getNoPasswordLink({ serviceConfig, requestId, rawTargets: SCHALTER_AN })).toBeUndefined();
    }
    expect(getAuthRequest).not.toHaveBeenCalled();
  });

  test("abgelaufene oder unbekannte Anfrage: Seite ohne Link statt Fehler", async () => {
    getAuthRequest.mockRejectedValue(new Error("Errors.AuthRequest.NotFound"));

    expect(await getNoPasswordLink({ serviceConfig, requestId: "oidc_V2_alt", rawTargets: SCHALTER_AN })).toBeUndefined();
  });

  test("Antwort ohne Client: kein Link", async () => {
    getAuthRequest.mockResolvedValue({ authRequest: undefined });

    expect(await getNoPasswordLink({ serviceConfig, requestId: "oidc_V2_abc", rawTargets: SCHALTER_AN })).toBeUndefined();
  });

  test("liest den Schalter aus der Umgebung, wenn nichts übergeben wird", async () => {
    getAuthRequest.mockResolvedValue({ authRequest: { clientId: AKADEMIE } });
    vi.stubEnv("NO_PASSWORD_LINK_TARGETS", SCHALTER_AN);
    try {
      expect(await getNoPasswordLink({ serviceConfig, requestId: "oidc_V2_abc" })).toBe(ZIEL);
    } finally {
      vi.unstubAllEnvs();
    }

    getAuthRequest.mockClear();
    vi.stubEnv("NO_PASSWORD_LINK_TARGETS", "");
    try {
      expect(await getNoPasswordLink({ serviceConfig, requestId: "oidc_V2_abc" })).toBeUndefined();
      expect(getAuthRequest).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
