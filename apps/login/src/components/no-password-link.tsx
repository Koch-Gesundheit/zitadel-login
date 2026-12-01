import { Translated } from "./translated";

// Fork Koch Gesundheit (Karte E-1954): zweiter Weg unter „Weiter“, durch eine feine Linie abgesetzt, derselbe Satz an
// derselben Stelle auf der Anmeldeseite und auf der Seite für den Code. „Weiter“ bleibt der einzige Hauptknopf; der Link
// trägt hell die Farbe und das 44-px-Fingerziel der übrigen Textlinks (wie „Neuen Code schicken“). Im Dunkelmodus nimmt er
// die Schriftfarbe: Das Branding setzt die dunkle Primärfarbe auf dasselbe #2E473B wie hell, auf dem dunklen Grund wären
// das rund 1,8 zu 1 (gemessen 01.12.2026 auf der Vorschau); unterstrichen und fett bleibt er als Link erkennbar.
export function NoPasswordLink({ href }: { href: string }) {
  return (
    <div
      className="border-divider-light dark:border-divider-dark text-text-light-secondary-500 dark:text-text-dark-secondary-500 mt-6 flex flex-wrap items-center gap-x-1.5 border-t pt-3 text-sm"
      data-testid="no-password-link"
    >
      <Translated i18nKey="question" namespace="noPasswordLink" />
      <a
        href={href}
        className="text-primary-light-500 hover:text-primary-light-400 dark:text-text-dark-500 hover:dark:text-text-dark-secondary-500 inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
        data-testid="no-password-link-anchor"
      >
        <Translated i18nKey="link" namespace="noPasswordLink" />
      </a>
    </div>
  );
}
