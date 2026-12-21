# Hersteller-Stand der Anmeldeseite (Fork Koch-Gesundheit)

Der Fork liefert nur die Anmeldeseite aus (Vercel-Projekt `zitadel-login`). Server, Konsole und Doku laufen bei Zitadel Cloud und werden aus diesem Repo weder gebaut noch ausgeliefert.

## Letzter Abgleich

07.12.2026, Auftrag `zitadel-login-abgleich-1207`.

| Teil                                           | Stand                                                                                  |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| `apps/login`                                   | zitadel/zitadel main `a97bb4d26` (04.12.2026), gleich Release v4.21.0 bis auf die Doku |
| `packages/zitadel-client`                      | derselbe Commit                                                                        |
| `proto/`                                       | derselbe Commit                                                                        |
| Rest des Monorepos (Go-Server, Konsole, Doku)  | `1e0b810dc` (01.07.2026), unverändert                                                  |
| Abhängigkeiten der Anmeldeseite im Lockfile    | aus dem Lockfile des Herstellers bei `a97bb4d26`                                       |

Hilfs-Commits (zweiter Elternteil der Abgleich-Merges): `91d68b580` (`apps/login`, `packages/zitadel-client`) und `16043711e` (`proto/`). Jeder Hilfs-Commit enthält den Baum des vorigen, nur die drei Teile oben kommen vom Hersteller.

## Nächster Abgleich

1. Hilfs-Commit bauen, Elternteil ist der letzte Hilfs-Commit (`16043711e`), damit Git nur die Hersteller-Änderungen seitdem zusammenführt:

   ```sh
   NEU=<Commit des Herstellers>
   export GIT_INDEX_FILE=/tmp/hersteller.idx
   git read-tree 16043711e
   git rm -r -q -f --cached apps/login packages/zitadel-client proto
   git read-tree --prefix=apps/login/ "$NEU:apps/login"
   git read-tree --prefix=packages/zitadel-client/ "$NEU:packages/zitadel-client"
   git read-tree --prefix=proto/ "$NEU:proto"
   T=$(git write-tree); unset GIT_INDEX_FILE
   C=$(git commit-tree "$T" -p 16043711e -m "Hilfs-Commit Hersteller-Abgleich")
   git merge --no-ff "$C"
   ```

2. Lockfile: die Einträge von `apps/login`, `packages/zitadel-client` und `packages/zitadel-proto` samt Abhängigkeitsbaum aus dem Lockfile des Herstellers übernehmen, den Rest behalten; danach `pnpm install --lockfile-only --frozen-lockfile` mit allen Workspace-Manifesten.
3. Fork-Anpassungen unten gegen den neuen Stand prüfen, Tests, Lint und Build laufen lassen.
4. Diese Datei mit dem neuen Stand und den neuen Hilfs-Commits fortschreiben.

## Fork-Anpassungen, die bleiben

| Anpassung                                                                 | Dateien                                                                                                    |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Bestätigung mit dem Code aus der Mail gilt 60 statt 5 Minuten (PR 11)      | `src/lib/server/verification-check.ts`                                                                     |
| Satz und Button „Neuen Code schicken“, unbrauchbarer Code, toter Link (PR 7, PR 11) | `src/components/set-password-form.tsx`, `src/lib/actions/password.ts`, `src/lib/code-errors.ts`, `src/lib/password-set.ts` |
| Konto-Klick mit gedrehtem Sitzungs-Token führt zur Passwortseite (PR 2)   | `src/lib/invalid-session-token.ts`, `src/lib/server/oidc.ts`, `src/components/session-item.tsx`            |
| Link „Kein Passwort?“ (E-1954)                                            | `src/lib/server/no-password-link.ts`, `src/components/no-password-link.tsx`, Seiten `loginname` und `verify` |
| Passkey-Fehler übersetzt (offener Punkt aus PR 11)                        | `src/lib/actions/passkeys.ts`                                                                              |
| Texte in Du-Form, Sprachdatei vor Texten aus der API                      | `locales/de.json`, `locales/en.json`, `src/i18n/merge-messages.ts`, `src/i18n/request.ts`                  |
| `ZITADEL_INSTANCE_HOST` für Zitadel Cloud hinter Vercel                   | `src/lib/server/host.ts`                                                                                   |
| Wiederholung nach 1,5 Sekunden beim Loginnamen                            | `src/lib/actions/loginname.ts`                                                                             |
| Gestaltung (Hinweise, Buttons, Passwort-Hinweis)                          | `src/components/alert.tsx`, `button.tsx`, `password-form.tsx`, `username-form.tsx`, `auth-methods.tsx`, `tailwind.config.mjs` |
| CI auf ubuntu-22.04, prüft immer die drei ausgelieferten Projekte         | `.github/workflows/lint_test_build.yml`                                                                    |
| Vercel-Bau mit `NX_LOAD_DOT_ENV_FILES=false`: Seite liegt unter `/`, nicht unter `/ui/v2/login` (E-2325, seit nx 24) | `vercel.json`                                                                                              |

Zur letzten Zeile: Vercel setzt `NEXT_PUBLIC_BASE_PATH` leer. Seit nx 24 (dotenv-expand 12) gilt ein leerer Wert beim Laden der `.env` als nicht gesetzt, nx legt dann `/ui/v2/login` aus `apps/login/.env` darüber, und jede Seite unter `/` antwortet 404 (Bau vom 21.12.2026). Ohne das Laden durch nx liest `next build` die `.env` selbst und lässt den leeren Wert stehen, wie es mit nx 21 war. Beim nächsten Abgleich: Die Zeile in `vercel.json` bleibt, auch wenn der Hersteller seine `vercel.json` ändert.
