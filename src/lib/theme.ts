// Light / dark mode preference. Stored in a cookie so the server renders the right class on <html>
// (no flash, and no inline script needed under the strict CSP).
export type ThemePref = "light" | "dark" | "system";
export const THEME_COOKIE = "mf-theme";
export const THEMES: ThemePref[] = ["light", "system", "dark"];

export function parseTheme(v: string | undefined | null): ThemePref {
  return v === "light" || v === "dark" || v === "system" ? v : "system";
}

/** Class for <html>: "dark" forces dark, "theme-system" follows the device setting, "" = light. */
export function themeClass(pref: ThemePref) {
  return pref === "dark" ? "dark" : pref === "system" ? "theme-system" : "";
}
