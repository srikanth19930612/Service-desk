// The console's top navigation tabs: which come first and which sit under "More". The
// organisation sets a default (Admin > Appearance and navigation) and each person may set
// their own on My account. Tabs a person cannot open are never shown either way.
import * as z from "zod";

export const NAV_TABS = [
  { href: "/", label: "Home", module: null },
  // Phase 435: the dashboards, on a page of their own; Home is the person's own work.
  { href: "/dashboard", label: "Dashboards", module: null },
  { href: "/requests", label: "Requests", module: "requests" },
  { href: "/approvals", label: "Approvals", module: null },
  { href: "/activities", label: "Activities", module: null },
  // The requesters list, for those who may manage users (the same list as Setup > Users).
  { href: "/requesters", label: "Requesters", module: "admin.users", action: "manage" },
  { href: "/problems", label: "Problems", module: "problems" },
  { href: "/changes", label: "Changes", module: "changes" },
  { href: "/releases", label: "Releases", module: "releases" },
  { href: "/solutions", label: "Solutions", module: "solutions" },
  { href: "/assets", label: "Assets", module: "assets" },
  { href: "/cmdb", label: "CMDB", module: "assets" },
  // The password vault, for those who hold its right (Phase 422).
  { href: "/passwords", label: "Passwords", module: "passwords" },
  // Phase 513: the Automation manager, for administrators of the whole desk.
  { href: "/automation", label: "Automation", module: "admin.automation", action: "manage", wholeDesk: true },
  { href: "/reports", label: "Reports", module: "reports" },
  { href: "/operations", label: "Operations", module: ["contracts", "purchases", "projects", "maintenance"] },
] as const satisfies readonly { href: string; label: string; module: string | readonly string[] | null; action?: string; /** Not for administrators of some sites only. */ wholeDesk?: true }[];
export type NavTab = (typeof NAV_TABS)[number];

/** Whether a person may open a tab: its module's "view" right, or the action the tab names. */
export function canOpenTab(tab: NavTab, can: (module: string, action: string, wholeDesk?: boolean) => boolean): boolean {
  if (!tab.module) return true;
  const action = "action" in tab ? tab.action : "view";
  return typeof tab.module === "string" ? can(tab.module, action, "wholeDesk" in tab) : tab.module.some((m) => can(m, action));
}

export const NavLayoutSchema = z.object({ order: z.array(z.string().max(40)).max(30).default([]), more: z.array(z.string().max(40)).max(30).default([]) });
export type NavLayout = z.infer<typeof NavLayoutSchema>;

export const parseNavLayout = (v: unknown): NavLayout | null => {
  const r = NavLayoutSchema.safeParse(v);
  return r.success && (r.data.order.length || r.data.more.length) ? r.data : null;
};

/** Tabs that never go under More: Home, and Requests, the desk's own work (at the owner's request). */
export const ALWAYS_IN_VIEW: readonly string[] = ["/", "/requests"];

/**
 * Orders the tabs and splits off "More". A tab the saved order does not name (one added since it
 * was saved) goes after the tab it follows by default, not to the end. Pure.
 */
export function arrangeTabs<T extends { href: string }>(tabs: readonly T[], layout: NavLayout | null): { main: T[]; more: T[] } {
  if (!layout) return { main: [...tabs], more: [] };
  const rank = (href: string): number => {
    const i = layout.order.indexOf(href);
    if (i !== -1) return i;
    // The nearest tab before it (in the default order) that the saved order names; else the start.
    const at = tabs.findIndex((t) => t.href === href);
    for (let j = at - 1; j >= 0; j--) {
      const k = layout.order.indexOf(tabs[j].href);
      if (k !== -1) return k + 0.5;
    }
    return -0.5;
  };
  const sorted = [...tabs].sort((a, b) => rank(a.href) - rank(b.href));
  const folded = (href: string) => !ALWAYS_IN_VIEW.includes(href) && layout.more.includes(href);
  return { main: sorted.filter((t) => !folded(t.href)), more: sorted.filter((t) => folded(t.href)) };
}

/** Reads the arrangement form: "pos_<href>" numbers and "more_<href>" checkboxes. */
export function navLayoutFromForm(formData: FormData): NavLayout {
  const rows = NAV_TABS.map((t, i) => ({ href: t.href, pos: Number(formData.get(`pos_${t.href}`)) || i + 1, more: formData.get(`more_${t.href}`) === "on" }));
  rows.sort((a, b) => a.pos - b.pos);
  return { order: rows.map((r) => r.href), more: rows.filter((r) => r.more && !ALWAYS_IN_VIEW.includes(r.href)).map((r) => r.href) };
}
