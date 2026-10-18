// Each person's appearance: light, dark or follow the device, and an accent colour. Applied as
// data attributes on <html>; globals.css maps them onto the colour palette.

export const THEMES = { system: "Follow my device", light: "Light", dark: "Dark" } as const;
export const ACCENTS = { indigo: "Indigo", blue: "Blue", teal: "Teal", violet: "Violet", rose: "Rose" } as const;
export type ThemeKey = keyof typeof THEMES;
export type AccentKey = keyof typeof ACCENTS;

export const themeOf = (v: unknown): ThemeKey => (typeof v === "string" && v in THEMES ? (v as ThemeKey) : "system");
export const accentOf = (v: unknown): AccentKey => (typeof v === "string" && v in ACCENTS ? (v as AccentKey) : "indigo");
