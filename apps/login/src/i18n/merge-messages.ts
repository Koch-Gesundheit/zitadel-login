import "server-only";

import { mergeMessages as mergeCatalogs } from "@/lib/server/merge-messages";

type Messages = Record<string, unknown>;

// Reihenfolge von unten nach oben: Englisch als Grundlage, darüber die Texte aus der Zitadel-API, zuletzt die Dateien in
// locales/. Die Datei muss gewinnen: Die API liefert für jede Sprache den vollen Satz mit Zitadels eingebautem Text (und
// antwortet nicht immer), sonst würde dieser unsere Änderungen in der Datei überdecken.
// Fork Koch Gesundheit: Der Hersteller mischt seit dem Abgleich vom 07.12.2026 mit `mergeMessages` aus
// `@/lib/server/merge-messages` (ohne deepmerge, schützt vor `__proto__`), aber in der Reihenfolge fallback, locale, custom;
// dort gewinnt die API. Wir rufen dieselbe Funktion mit unserer Reihenfolge auf.
export function mergeMessages({ fallback, locale, custom }: { fallback: Messages; locale: Messages; custom: Messages }) {
  return mergeCatalogs(fallback, custom, locale) as Record<string, string>;
}
