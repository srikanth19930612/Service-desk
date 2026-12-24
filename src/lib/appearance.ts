// Each person's appearance: light, dark or follow the device, an accent colour and a text size.
// Applied as data attributes on <html>; globals.css maps them onto the palette and root font size.

export const THEMES = { system: "Follow my device", light: "Light", dark: "Dark" } as const;
export const ACCENTS = { indigo: "Studio violet", blue: "Blue", teal: "Teal", violet: "Purple", rose: "Rose" } as const;
export type ThemeKey = keyof typeof THEMES;
export type AccentKey = keyof typeof ACCENTS;

// Phase 425: "auto" grows with the width of the screen (globals.css), for large and 4K monitors.
export const FONT_SIZES = { small: "Small", normal: "Normal", large: "Large", auto: "Automatic (grows on large screens)" } as const;
export type FontSizeKey = keyof typeof FONT_SIZES;

export const themeOf = (v: unknown): ThemeKey => (typeof v === "string" && v in THEMES ? (v as ThemeKey) : "system");
export const accentOf = (v: unknown): AccentKey => (typeof v === "string" && v in ACCENTS ? (v as AccentKey) : "indigo");
export const fontSizeOf = (v: unknown): FontSizeKey => (typeof v === "string" && v in FONT_SIZES ? (v as FontSizeKey) : "normal");

/** The look to use: the person's own choices when allowed and set, else the organisation's. Pure. */
export function resolveLook(
  person: { uiTheme: string | null; uiAccent: string | null; uiFontSize: string | null } | null,
  org: { theme: string; accent: string; fontSize: string; allowPersonal: boolean },
) {
  const own = org.allowPersonal ? person : null;
  return { theme: themeOf(own?.uiTheme ?? org.theme), accent: accentOf(own?.uiAccent ?? org.accent), fontSize: fontSizeOf(own?.uiFontSize ?? org.fontSize) };
}

/**
 * The console's module menu: a labelled sidebar, a compact sidebar of icons, or tabs along the
 * top. The keys are the stored values (unchanged since Phase 96); only the labels are ours.
 */
export const NAV_STYLES = { sidebar: "Sidebar", lite: "Compact sidebar", topbar: "Top navigation" } as const;
/** The menu's background. The keys are the stored values; "charcoal" is the dark menu, "white" the light one. */
export const NAV_BACKGROUNDS = { charcoal: "Dark menu", white: "Light menu" } as const;
export type NavStyleKey = keyof typeof NAV_STYLES;
export type NavBackgroundKey = keyof typeof NAV_BACKGROUNDS;

export const navStyleOf = (v: unknown): NavStyleKey => (typeof v === "string" && v in NAV_STYLES ? (v as NavStyleKey) : "sidebar");
export const navBackgroundOf = (v: unknown): NavBackgroundKey => (typeof v === "string" && v in NAV_BACKGROUNDS ? (v as NavBackgroundKey) : "charcoal");

/** The navigation to show: the person's own when allowed and set, else the organisation's. Pure. */
export function resolveNav(person: { uiNav: string | null; uiNavBg: string | null } | null, org: { navStyle: string; navBackground: string; allowPersonal: boolean }) {
  const own = org.allowPersonal ? person : null;
  return { style: navStyleOf(own?.uiNav ?? org.navStyle), background: navBackgroundOf(own?.uiNavBg ?? org.navBackground) };
}

