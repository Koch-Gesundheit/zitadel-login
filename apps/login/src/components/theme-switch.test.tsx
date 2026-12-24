import { render } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import de from "../../locales/de.json";
import ThemeSwitch from "./theme-switch";

vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "system" }) }));
vi.mock("./branding-context", () => ({ useThemeMode: () => 1 }));
vi.mock("@zitadel/proto/zitadel/settings/v2/branding_settings_pb", () => ({
  ThemeMode: { LIGHT: 2, DARK: 3 },
}));

test("names all three display options in German and announces the active one", () => {
  const { themeLight: light, themeSystem: system, themeDark: dark } = de.common;
  const { getByRole } = render(<ThemeSwitch labels={{ light, system, dark }} />);
  expect(getByRole("button", { name: "Helle Darstellung", pressed: false })).toBeTruthy();
  expect(getByRole("button", { name: "Geräteeinstellung übernehmen", pressed: true })).toBeTruthy();
  expect(getByRole("button", { name: "Dunkle Darstellung", pressed: false })).toBeTruthy();
});
