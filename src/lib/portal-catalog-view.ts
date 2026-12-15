// Phase 362: the portal's service catalog in three layouts, as the reference's requester portal has
// them: Panel (each category a panel holding its templates), Card (one card per template) and List
// (compact rows). The layout is each person's own choice, kept on their user record beside their
// lists' display densities, under a key of its own. List is the catalog as it was before it had a
// choice, so nobody's catalog changes until they choose. The page works out one set of templates
// (the ones the person may use, in the category and search they are on) and every layout draws that
// same set. Pure: the page, the save and the tests share it.

export const CATALOG_VIEWS = { panel: "Panel", card: "Card", list: "List" } as const;
export type CatalogView = keyof typeof CATALOG_VIEWS;
export const isCatalogView = (v: unknown): v is CatalogView => typeof v === "string" && Object.hasOwn(CATALOG_VIEWS, v);

/** The catalog of a person who never chose: the rows it always had. */
export const DEFAULT_CATALOG_VIEW: CatalogView = "list";

/** The choice's key in `User.listDensity`, beside the lists' densities ({ requests: "compact", portalCatalog: "card" }). */
export const CATALOG_VIEW_KEY = "portalCatalog";

/** A person's stored layout; the default when they made no choice or the stored value is not one of the three. */
export function catalogViewOf(saved: unknown): CatalogView {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return DEFAULT_CATALOG_VIEW;
  const v = Object.hasOwn(saved, CATALOG_VIEW_KEY) ? (saved as Record<string, unknown>)[CATALOG_VIEW_KEY] : undefined;
  return isCatalogView(v) ? v : DEFAULT_CATALOG_VIEW;
}

/** The stored choices with the catalog's layout changed and everything else as it was; the default leaves the key out. */
export function withCatalogView(saved: unknown, view: CatalogView): Record<string, unknown> {
  const out: Record<string, unknown> = saved && typeof saved === "object" && !Array.isArray(saved) ? { ...saved } : {};
  if (view === DEFAULT_CATALOG_VIEW) delete out[CATALOG_VIEW_KEY];
  else out[CATALOG_VIEW_KEY] = view;
  return out;
}

/** What the catalog reads of a template to place it. */
export type CatalogTemplate = {
  id: string;
  name: string;
  description: string | null;
  kind: string;
  serviceCategoryId: string | null;
  serviceCategory: { id: string; name: string; description: string | null; icon: string; sortOrder: number } | null;
};

/** The two groups of templates without a service category. */
export const INCIDENTS_NODE = "incidents";
export const OTHER_NODE = "other";

/** Whether a template sits under a tree node: "" is all, then the uncategorised incidents, the other uncategorised ones, or a category id. */
export function inCatalogNode(t: CatalogTemplate, node: string): boolean {
  if (!node) return true;
  if (node === INCIDENTS_NODE) return !t.serviceCategory && t.kind === "INCIDENT";
  if (node === OTHER_NODE) return !t.serviceCategory && t.kind !== "INCIDENT";
  return t.serviceCategoryId === node;
}

/** The group a template is listed under, as its row, its card and its panel name it. */
export const catalogGroupLabel = (t: CatalogTemplate) => t.serviceCategory?.name ?? (t.kind === "INCIDENT" ? "Report a problem" : "Other requests");

export type CatalogGroup<T> = { key: string; label: string; description: string | null; icon: string | null; templates: T[] };

/**
 * The groups of a set of templates, in the tree's order: the uncategorised incidents, the service
 * categories by their Setup order and then by name, the other uncategorised templates. Built from
 * the templates handed in and nothing else, so a group never names a category the person would
 * find empty, and every template is in exactly one group, in the order it came.
 */
export function catalogGroups<T extends CatalogTemplate>(templates: readonly T[]): CatalogGroup<T>[] {
  const categories = new Map<string, NonNullable<T["serviceCategory"]>>();
  for (const t of templates) if (t.serviceCategory) categories.set(t.serviceCategory.id, t.serviceCategory);
  const under = (node: string) => templates.filter((t) => inCatalogNode(t, node));
  const incidents = under(INCIDENTS_NODE);
  const other = under(OTHER_NODE);
  return [
    ...(incidents.length ? [{ key: INCIDENTS_NODE, label: "Report a problem", description: null, icon: null, templates: incidents }] : []),
    ...[...categories.values()]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map((c) => ({ key: c.id, label: c.name, description: c.description?.trim() || null, icon: c.icon, templates: under(c.id) })),
    ...(other.length ? [{ key: OTHER_NODE, label: "Other requests", description: null, icon: null, templates: other }] : []),
  ];
}

/** The templates of a set that sit under a tree node and hold the search's words in their name, description or category. */
export function catalogMatches<T extends CatalogTemplate>(templates: readonly T[], node: string, search: string): T[] {
  const q = search.trim().toLowerCase();
  return templates.filter((t) => inCatalogNode(t, node) && (!q || `${t.name} ${t.description ?? ""} ${t.serviceCategory?.name ?? ""}`.toLowerCase().includes(q)));
}
