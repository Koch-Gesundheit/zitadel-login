import { mergeMessages } from "@/i18n/merge-messages";
import { cleanup, render, screen } from "@testing-library/react";
import { AbstractIntlMessages, NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { afterEach, describe, expect, test } from "vitest";
import de from "../../locales/de.json";
import en from "../../locales/en.json";
import { NoPasswordLink } from "./no-password-link";

const HREF = "https://akademie.drsimonekoch.de/login/link/advent-2026?email=gast%40beispiel.de";

// Wie in src/i18n/request.ts: Englisch als Grundlage, darüber die Datei der Sprache
function renderIn(locale: "de" | "en", ui: ReactElement) {
  const messages = mergeMessages({ fallback: en, custom: {}, locale: locale === "de" ? de : en });
  return render(
    <NextIntlClientProvider locale={locale} messages={messages as unknown as AbstractIntlMessages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("Link ohne Passwort unter „Weiter“ (E-1954)", () => {
  afterEach(cleanup);

  test("de: „Kein Passwort?“ und genau ein Link „Link per E-Mail anfordern“ auf das Ziel", () => {
    renderIn("de", <NoPasswordLink href={HREF} />);

    expect(screen.getByText("Kein Passwort?")).toHaveAttribute("data-i18n-key", "noPasswordLink.question");
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Link per E-Mail anfordern" })).toHaveAttribute("href", HREF);
  });

  test("en: Rückfall für alle anderen Sprachen", () => {
    renderIn("en", <NoPasswordLink href={HREF} />);

    expect(screen.getByText("No password?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get a sign-in link by email" })).toHaveAttribute("href", HREF);
  });

  test("abgesetzt durch eine feine Linie, Fingerziel 44 px, öffnet im selben Fenster", () => {
    renderIn("de", <NoPasswordLink href={HREF} />);

    const box = screen.getByTestId("no-password-link");
    expect(box.className).toContain("border-t");
    expect(box.className).toContain("border-divider-light");
    const link = screen.getByTestId("no-password-link-anchor");
    expect(link.className).toContain("min-h-11");
    expect(link).not.toHaveAttribute("target");
  });

  test("Dunkelmodus: Schriftfarbe statt der dunklen Primärfarbe (die im Branding gleich der hellen ist)", () => {
    renderIn("de", <NoPasswordLink href={HREF} />);

    const klassen = screen.getByTestId("no-password-link-anchor").className.split(/\s+/);
    expect(klassen).toContain("text-primary-light-500");
    expect(klassen).toContain("dark:text-text-dark-500");
    expect(klassen.filter((k) => k.startsWith("dark:text-primary"))).toEqual([]);
  });
});
