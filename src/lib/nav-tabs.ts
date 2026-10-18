// The console's top navigation tabs: which come first and which sit under "More". The
// organisation sets a default (Admin > Appearance and navigation) and each person may set
// their own on My account. Tabs a person cannot open are never shown either way.
import * as z from "zod";

export const NAV_TABS = [
  { href: "/", label: "Home", module: null },
  { href: "/requests", label: "Requests", module: "requests" },
  { href: "/approvals", label: "Approvals", module: null },
  { href: "/activities", label: "Activities", module: null },
  { href: "/problems", label: "Problems", module: "problems" },
  { href: "/changes", label: "Changes", module: "changes" },
  { href: "/releases", label: "Releases", module: "releases" },
  { href: "/solutions", label: "Solutions", module: "solutions" },
  { href: "/assets", label: "Assets", module: "assets" },
  { href: "/cmdb", label: "CMDB", module: "assets" },
  { href: "/reports", label: "Reports", module: "reports" },
  { href: "/operations", label: "Operations", module: ["contracts", "purchases", "projects", "maintenance"] },
] as const satisfies readonly { href: string; label: string; module: string | readonly string[] | null }[];
export type NavTab = (typeof NAV_TABS)[number];

export const NavLayoutSchema = z.object({ order: z.array(z.string().max(40)).max(30).default([]), more: z.array(z.string().max(40)).max(30).default([]) });
export type NavLayout = z.infer<typeof NavLayoutSchema>;

export const parseNavLayout = (v: unknown): NavLayout | null => {
  const r = NavLayoutSchema.safeParse(v);
  return r.success && (r.data.order.length || r.data.more.length) ? r.data : null;
};

/** Orders the tabs (unknown ones keep their place at the end) and splits off "More". Pure. */
export function arrangeTabs<T extends { href: string }>(tabs: readonly T[], layout: NavLayout | null): { main: T[]; more: T[] } {
  if (!layout) return { main: [...tabs], more: [] };
  const rank = (href: string) => {
    const i = layout.order.indexOf(href);
    return i === -1 ? layout.order.length + tabs.findIndex((t) => t.href === href) : i;
  };
  const sorted = [...tabs].sort((a, b) => rank(a.href) - rank(b.href));
  // Home always stays in view.
  return { main: sorted.filter((t) => t.href === "/" || !layout.more.includes(t.href)), more: sorted.filter((t) => t.href !== "/" && layout.more.includes(t.href)) };
}

/** Reads the arrangement form: "pos_<href>" numbers and "more_<href>" checkboxes. */
export function navLayoutFromForm(formData: FormData): NavLayout {
  const rows = NAV_TABS.map((t, i) => ({ href: t.href, pos: Number(formData.get(`pos_${t.href}`)) || i + 1, more: formData.get(`more_${t.href}`) === "on" }));
  rows.sort((a, b) => a.pos - b.pos);
  return { order: rows.map((r) => r.href), more: rows.filter((r) => r.more && r.href !== "/").map((r) => r.href) };
}
