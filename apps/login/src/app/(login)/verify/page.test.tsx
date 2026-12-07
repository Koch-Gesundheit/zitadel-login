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
const ADRESSE = "gast+advent@beispiel.de";

const getAuthRequest = vi.fn();

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

vi.mock("@/lib/server/service-url", () => ({
  getServiceConfig: () => ({ serviceConfig: { baseUrl: "https://id.example.test" } }),
}));

vi.mock("@/lib/server/session", () => ({
  loadMostRecentSession: async () => ({ factors: { user: { id: "user-1", loginName: ADRESSE, displayName: "Gast" } } }),
}));

vi.mock("@/lib/server/zitadel", () => ({
  getAuthRequest: (...args: unknown[]) => getAuthRequest(...args),
  getBrandingSettings: async () => undefined,
  getLoginSettings: async () => ({ ignoreUnknownUsernames: true }),
  getUserByID: async () => undefined,
  searchUsers: async () => ({ result: [] }),
}));

vi.mock("@/components/dynamic-theme", () => ({
  DynamicTheme: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/user-avatar", () => ({
  UserAvatar: () => null,
}));

vi.mock("@/components/verify-form", () => ({
  VerifyForm: () => (
    <form data-testid="verify-form">
      <button type="submit" data-testid="submit-button">
        Weiter
      </button>
    </form>
  ),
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

const EINLADUNG = { loginName: ADRESSE, invite: "true", codeSent: "true", requestId: "oidc_V2_abc", organization: "org-1" };

describe("Seite für den Code /verify mit dem Link ohne Passwort (E-1954)", () => {
  beforeEach(() => {
    getAuthRequest.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  test("Schalter aus: Seite wie bisher, keine Anfrage nach dem Client", async () => {
    vi.stubEnv("NO_PASSWORD_LINK_TARGETS", "");

    await renderPage(EINLADUNG);

    expect(screen.getByTestId("verify-form")).toBeInTheDocument();
    expect(screen.queryByTestId("no-password-link")).not.toBeInTheDocument();
    expect(getAuthRequest).not.toHaveBeenCalled();
  });

  test("Schalter an, Einladung aus der Akademie: Link unter „Weiter“ mit der Adresse als ?email=", async () => {
    vi.stubEnv("NO_PASSWORD_LINK_TARGETS", `${AKADEMIE}=${ZIEL}`);
    getAuthRequest.mockResolvedValue({ authRequest: { clientId: AKADEMIE } });

    await renderPage(EINLADUNG);

    const link = screen.getByRole("link", { name: "Link per E-Mail anfordern" });
    const href = link.getAttribute("href") ?? "";
    expect(href.startsWith(ZIEL + "?")).toBe(true);
    expect(new URL(href).searchParams.get("email")).toBe(ADRESSE);
    const form = screen.getByTestId("verify-form");
    expect(
      form.compareDocumentPosition(screen.getByTestId("no-password-link")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  test("ohne Einladung (Bestätigung der Adresse nach einer Registrierung): kein Link und keine Anfrage", async () => {
    vi.stubEnv("NO_PASSWORD_LINK_TARGETS", `${AKADEMIE}=${ZIEL}`);
    getAuthRequest.mockResolvedValue({ authRequest: { clientId: AKADEMIE } });

    await renderPage({ ...EINLADUNG, invite: "false" });
    expect(screen.queryByTestId("no-password-link")).not.toBeInTheDocument();
    cleanup();

    const { invite: _ohne, ...ohneInvite } = EINLADUNG;
    await renderPage(ohneInvite);
    expect(screen.queryByTestId("no-password-link")).not.toBeInTheDocument();
    expect(getAuthRequest).not.toHaveBeenCalled();
  });

  test("Gegenprobe: Einladung aus einer anderen App sieht nichts Neues", async () => {
    vi.stubEnv("NO_PASSWORD_LINK_TARGETS", `${AKADEMIE}=${ZIEL}`);
    getAuthRequest.mockResolvedValue({ authRequest: { clientId: ANDERE_APP } });

    await renderPage(EINLADUNG);

    expect(screen.getByTestId("verify-form")).toBeInTheDocument();
    expect(screen.queryByTestId("no-password-link")).not.toBeInTheDocument();
  });
});
