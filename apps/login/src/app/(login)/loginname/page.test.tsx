import { mergeMessages } from "@/i18n/merge-messages";
import { cleanup, render, screen } from "@testing-library/react";
import { AbstractIntlMessages, NextIntlClientProvider } from "next-intl";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import de from "../../../../locales/de.json";
import en from "../../../../locales/en.json";
import Page from "./page";

const AKADEMIE = "380127431534618354";
const ANDERE_APP = "376817434859934535";
const ZIEL = "https://akademie.drsimonekoch.de/login/link/advent-2026";

const getAuthRequest = vi.fn();
const getLoginSettings = vi.fn();

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

vi.mock("@/lib/server/service-url", () => ({
  getServiceConfig: () => ({ serviceConfig: { baseUrl: "https://id.example.test" } }),
}));

vi.mock("@/lib/server/zitadel", () => ({
  getAuthRequest: (...args: unknown[]) => getAuthRequest(...args),
  getLoginSettings: (...args: unknown[]) => getLoginSettings(...args),
  getDefaultOrg: async () => ({ id: "org-1" }),
  getActiveIdentityProviders: async () => ({ identityProviders: [] }),
  getBrandingSettings: async () => undefined,
}));

vi.mock("@/components/dynamic-theme", () => ({
  DynamicTheme: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/username-form", () => ({
  UsernameForm: () => (
    <form data-testid="username-form">
      <button type="submit" data-testid="submit-button">
        Weiter
      </button>
    </form>
  ),
}));

vi.mock("@/components/sign-in-with-idp", () => ({
  SignInWithIdp: () => null,
}));

function renderDe(ui: ReactElement) {
  const messages = mergeMessages({ fallback: en, custom: {}, locale: de });
  return render(
    <NextIntlClientProvider locale="de" messages={messages as unknown as AbstractIntlMessages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

async function renderPage(searchParams: Record<string, string>) {
  const ui = await Page({ searchParams: Promise.resolve(searchParams) });
  return renderDe(ui as ReactElement);
}

describe("Anmeldeseite /loginname mit dem Link ohne Passwort (E-1954)", () => {
  beforeEach(() => {
    getAuthRequest.mockReset();
    getLoginSettings.mockReset();
    getLoginSettings.mockResolvedValue({ allowLocalAuthentication: true, allowExternalIdp: false });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  test("Schalter aus: Seite wie bisher, keine Anfrage nach dem Client", async () => {
    vi.stubEnv("NO_PASSWORD_LINK_TARGETS", "");

    await renderPage({ requestId: "oidc_V2_abc" });

    expect(screen.getByTestId("username-form")).toBeInTheDocument();
    expect(screen.queryByTestId("no-password-link")).not.toBeInTheDocument();
    expect(getAuthRequest).not.toHaveBeenCalled();
  });

  test("Schalter an, Anmeldung aus der Akademie: Link unter „Weiter“, ohne Adresse", async () => {
    vi.stubEnv("NO_PASSWORD_LINK_TARGETS", `${AKADEMIE}=${ZIEL}`);
    getAuthRequest.mockResolvedValue({ authRequest: { clientId: AKADEMIE } });

    await renderPage({ requestId: "oidc_V2_abc", loginName: "gast@beispiel.de" });

    const link = screen.getByRole("link", { name: "Link per E-Mail anfordern" });
    expect(link).toHaveAttribute("href", ZIEL);
    expect(screen.getByText("Kein Passwort?")).toBeInTheDocument();
    // unter dem Formular mit „Weiter“, nicht davor
    const form = screen.getByTestId("username-form");
    expect(
      form.compareDocumentPosition(screen.getByTestId("no-password-link")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(getAuthRequest).toHaveBeenCalledWith({
      serviceConfig: { baseUrl: "https://id.example.test" },
      authRequestId: "V2_abc",
    });
  });

  test("Gegenprobe: Anmeldung aus einer anderen App sieht nichts Neues", async () => {
    vi.stubEnv("NO_PASSWORD_LINK_TARGETS", `${AKADEMIE}=${ZIEL}`);
    getAuthRequest.mockResolvedValue({ authRequest: { clientId: ANDERE_APP } });

    await renderPage({ requestId: "oidc_V2_abc" });

    expect(screen.getByTestId("username-form")).toBeInTheDocument();
    expect(screen.queryByTestId("no-password-link")).not.toBeInTheDocument();
  });

  test("ohne Anmeldung einer App (direkter Aufruf): kein Link", async () => {
    vi.stubEnv("NO_PASSWORD_LINK_TARGETS", `${AKADEMIE}=${ZIEL}`);

    await renderPage({});

    expect(screen.queryByTestId("no-password-link")).not.toBeInTheDocument();
    expect(getAuthRequest).not.toHaveBeenCalled();
  });

  test("ohne lokale Anmeldung (kein Formular): kein Link", async () => {
    vi.stubEnv("NO_PASSWORD_LINK_TARGETS", `${AKADEMIE}=${ZIEL}`);
    getLoginSettings.mockResolvedValue({ allowLocalAuthentication: false, allowExternalIdp: false });
    getAuthRequest.mockResolvedValue({ authRequest: { clientId: AKADEMIE } });

    await renderPage({ requestId: "oidc_V2_abc" });

    expect(screen.queryByTestId("username-form")).not.toBeInTheDocument();
    expect(screen.queryByTestId("no-password-link")).not.toBeInTheDocument();
  });
});
