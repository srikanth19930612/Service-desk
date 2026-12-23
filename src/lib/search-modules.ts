// Phase 405: the modules the search can look in, and who may look in each. The search itself
// (search.ts) reads the database; this list is what the box, the search page and the service all
// agree on, and it is pure so the rules are tested without one. A module is offered only to a
// person who holds the permission its own pages ask for; the per-record scope stays with each
// module's scope function in search.ts.
import { scopeFor, type Grant } from "@/lib/permissions";

type ModuleDef = {
  key: string;
  /** The heading of the module's results, and its name in the picker. */
  label: string;
  /** The permission its pages ask for. */
  module: string;
  action: string;
  /** Understands the field filters (search-filters.ts). */
  filters?: true;
};

/** In the order results are shown. */
export const SEARCH_MODULES = [
  { key: "requests", label: "Requests", module: "requests", action: "view", filters: true },
  { key: "archived", label: "Archived requests", module: "requests", action: "view", filters: true },
  { key: "problems", label: "Problems", module: "problems", action: "view" },
  { key: "changes", label: "Changes", module: "changes", action: "view" },
  { key: "releases", label: "Releases", module: "releases", action: "view" },
  { key: "solutions", label: "Solutions", module: "solutions", action: "view" },
  { key: "assets", label: "Assets", module: "assets", action: "view" },
  // Consumables, software and configuration items follow the assets permission, as their pages do.
  { key: "consumables", label: "Consumables", module: "assets", action: "view" },
  { key: "software", label: "Software", module: "assets", action: "view" },
  { key: "cmdb", label: "Configuration items", module: "assets", action: "view" },
  { key: "contracts", label: "Contracts", module: "contracts", action: "view" },
  { key: "purchases", label: "Purchase orders", module: "purchases", action: "view" },
  { key: "maintenance", label: "Maintenance", module: "maintenance", action: "view" },
  { key: "projects", label: "Projects", module: "projects", action: "view" },
  // People are listed in Setup, so only its user managers find them.
  { key: "people", label: "People", module: "admin.users", action: "manage" },
] as const satisfies readonly ModuleDef[];

export type SearchModuleKey = (typeof SEARCH_MODULES)[number]["key"];
export type SearchModuleChoice = { key: SearchModuleKey; label: string };

/** The picker's order, as the reference lists its modules; ours it lacks come last. */
const PICKER_ORDER: SearchModuleKey[] = [
  "requests",
  "archived",
  "problems",
  "changes",
  "releases",
  "assets",
  "consumables",
  "software",
  "purchases",
  "contracts",
  "solutions",
  "cmdb",
  "maintenance",
  "projects",
  "people",
];

const BY_KEY = new Map<string, ModuleDef>(SEARCH_MODULES.map((m) => [m.key, m]));

/** A module key from an address ("?in=changes"), or "" for anything else. */
export const searchModuleOf = (v: unknown): SearchModuleKey | "" => (typeof v === "string" && BY_KEY.has(v) ? (v as SearchModuleKey) : "");

export const searchModuleLabel = (key: SearchModuleKey) => BY_KEY.get(key)!.label;

/** True when the person holds the permission the module's pages ask for. */
export function canSearchModule(grants: Grant[], key: SearchModuleKey): boolean {
  const def = BY_KEY.get(key)!;
  return scopeFor(grants, def.module, def.action) !== null;
}

/** The modules to offer this person, in the picker's order. */
export function searchModulesFor(grants: Grant[]): SearchModuleChoice[] {
  return PICKER_ORDER.filter((key) => canSearchModule(grants, key)).map((key) => ({ key, label: searchModuleLabel(key) }));
}

/** The module an address asks for when the person may search it; "" (every module) otherwise. */
export function chosenSearchModule(grants: Grant[], v: unknown): SearchModuleKey | "" {
  const key = searchModuleOf(v);
  return key && canSearchModule(grants, key) ? key : "";
}

/** True for the modules the field filters narrow (requests, live and archived). */
export const moduleTakesFilters = (key: SearchModuleKey) => "filters" in BY_KEY.get(key)! && BY_KEY.get(key)!.filters === true;
