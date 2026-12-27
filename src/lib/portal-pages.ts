// Phase 344: portal home pages per user group, after the reference's Requester Portal
// Customization. An admin lays out home pages (which widgets, in what order, how many columns,
// whether the welcome card and the shortcut cards show) and shares each with user groups or makes
// one the default. A requester gets the first active page, in the admin's order, shared with one of
// their groups or (Phase 500) with their customer; else the active default page; else the standard home, unchanged.
//
// A page only picks and orders widgets: what a widget may show is still decided by the portal's
// own settings (the tab a widget belongs to, the knowledge base being on, the satisfaction survey
// being on). A layout never widens what a requester sees.
import { db } from "@/lib/db";

export const PORTAL_WIDGETS = {
  summary: "My summary",
  announcements: "Announcements",
  popular: "Popular solutions",
  assets: "My assets",
  // Phase 352: the requester's own satisfaction surveys still waiting for an answer.
  surveys: "My pending surveys",
  // Phase 353: the consumables issued to the requester, under the name the Assets tab gives that
  // view (ASSET_VIEWS.consumables in portal-assets.ts; a test keeps the two alike).
  consumables: "Consumables given to me",
  // Phase 354: the request templates the requester raises most, each opening its form.
  frequent: "Frequently used templates",
} as const;
export type PortalWidget = keyof typeof PORTAL_WIDGETS;
export const PORTAL_WIDGET_KEYS = Object.keys(PORTAL_WIDGETS) as PortalWidget[];

/**
 * The standard home's widgets, in its order. A widget added later goes last, so the others keep
 * their places; a stored page lists its own widgets and gets a new one only when an admin adds it.
 */
export const STANDARD_WIDGETS: PortalWidget[] = ["summary", "announcements", "popular", "assets", "surveys", "consumables", "frequent"];

export const PAGE_COLUMNS = [1, 2, 3, 4] as const;
export type PageColumns = (typeof PAGE_COLUMNS)[number];

/** Known widget keys only, each once, in the stored order (a key removed later must not break the home). Pure. */
export function cleanWidgets(raw: readonly string[]): PortalWidget[] {
  const out: PortalWidget[] = [];
  for (const k of raw) if (Object.hasOwn(PORTAL_WIDGETS, k) && !out.includes(k as PortalWidget)) out.push(k as PortalWidget);
  return out;
}

export const cleanColumns = (n: number): PageColumns => (PAGE_COLUMNS.includes(n as PageColumns) ? (n as PageColumns) : 3);

/**
 * The admin form's widget choice: a position (1 to the number of widgets, blank: not shown) per widget, posted as
 * pos_<key>. The widgets with a position, by position (ties keep the catalogue's order). Pure.
 */
export function widgetsFromPositions(data: Record<string, unknown>): PortalWidget[] {
  return PORTAL_WIDGET_KEYS.map((k, i) => ({ k, i, pos: Number(data[`pos_${k}`] || 0) }))
    .filter((w) => Number.isInteger(w.pos) && w.pos > 0)
    .sort((a, b) => a.pos - b.pos || a.i - b.i)
    .map((w) => w.k);
}

type PageLike = { id: string; userGroupIds: string[]; customerIds: string[]; isDefault: boolean; isActive: boolean; sortOrder: number; name: string };

/** Pages in the admin's order: sortOrder, then name. Pure. */
export function inPageOrder<T extends PageLike>(pages: T[]): T[] {
  return [...pages].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

/**
 * The page a person with these user groups and this customer gets: the first active page shared
 * with one of their groups or with their customer, else the active default page, else none (the standard home). An inactive default does not
 * fall through to another page. Pure.
 */
export function pickPortalPage<T extends PageLike>(pages: T[], groupIds: readonly string[], customerId: string | null = null): T | null {
  const active = inPageOrder(pages.filter((p) => p.isActive));
  return active.find((p) => !p.isDefault && (p.userGroupIds.some((g) => groupIds.includes(g)) || (customerId !== null && p.customerIds.includes(customerId)))) ?? active.find((p) => p.isDefault) ?? null;
}

/** Who a page reaches, as the admin list shows it: everyone, the groups and customers it names, or nobody. Pure. */
export function accessLevel(page: { isDefault: boolean; userGroupIds: string[]; customerIds: string[] }): "all" | "groups" | "none" {
  return page.isDefault ? "all" : page.userGroupIds.length || page.customerIds.length ? "groups" : "none";
}

/** What the home lays out: from a page, or the standard home (page null). */
export type HomeLayout = {
  page: { id: string; name: string } | null;
  widgets: PortalWidget[];
  /** null: the standard home's own column rule. */
  columns: PageColumns | null;
  showBanner: boolean;
  showTiles: boolean;
};

export const STANDARD_LAYOUT: HomeLayout = { page: null, widgets: STANDARD_WIDGETS, columns: null, showBanner: true, showTiles: true };

type PageRow = PageLike & { columns: number; widgets: string[]; showBanner: boolean; showTiles: boolean };

export function layoutOf(page: PageRow | null): HomeLayout {
  if (!page) return STANDARD_LAYOUT;
  return {
    page: { id: page.id, name: page.name },
    widgets: cleanWidgets(page.widgets),
    columns: cleanColumns(page.columns),
    showBanner: page.showBanner,
    showTiles: page.showTiles,
  };
}

/**
 * The widgets of a layout that the portal's settings allow, in the layout's order. `allowed` says,
 * per widget, whether the portal would show it at all (its tab on, the knowledge base on, the
 * satisfaction survey on; the consumables widget goes with the Assets tab, the frequently used
 * templates with the Catalog tab). Pure.
 */
export function shownWidgets(layout: HomeLayout, allowed: Record<PortalWidget, boolean>): PortalWidget[] {
  return layout.widgets.filter((w) => allowed[w]);
}

const PAGE_SELECT = { id: true, name: true, userGroupIds: true, customerIds: true, isDefault: true, isActive: true, sortOrder: true, columns: true, widgets: true, showBanner: true, showTiles: true } as const;

/** The layout of the home for a person in these user groups, of this customer. */
export async function homeLayoutFor(groupIds: readonly string[], customerId: string | null = null): Promise<HomeLayout> {
  const pages = await db.portalPage.findMany({ where: { isActive: true }, select: PAGE_SELECT });
  return layoutOf(pickPortalPage(pages, groupIds, customerId));
}

/** One page's layout, for an admin's preview (active or not); null when there is no such page. */
export async function previewLayout(id: string): Promise<HomeLayout | null> {
  const page = await db.portalPage.findUnique({ where: { id }, select: PAGE_SELECT });
  return page ? layoutOf(page) : null;
}

/**
 * Grid classes for the widget row. Spelled out in full: Tailwind only generates classes it finds
 * written in the source. Pure.
 */
export function widgetGridClass(columns: PageColumns | null, count: number): string {
  if (columns === null) return count === 4 ? "md:grid-cols-2 2xl:grid-cols-4" : "lg:grid-cols-3";
  return { 1: "grid-cols-1", 2: "md:grid-cols-2", 3: "lg:grid-cols-3", 4: "md:grid-cols-2 2xl:grid-cols-4" }[columns];
}
