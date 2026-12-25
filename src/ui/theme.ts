export type Theme = "light" | "dark";
export const THEME_COOKIE = "portal_theme";
export const isTheme = (value: string): value is Theme => value === "light" || value === "dark";
