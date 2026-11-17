// Phase 233: the reference's Data Export (CSV) on the request list: which requests go in the file.
// All data (up to 10,000 records, whatever the view), all data from the current view (its view,
// filters, search and sort; the default), or the requests ticked in it. Pure.

export const EXPORT_SCOPES = {
  all: "All data (up to 10,000 records)",
  view: "All data from the current view",
  selected: "Selected data from the current view",
} as const;
export type ExportScope = keyof typeof EXPORT_SCOPES;

/** The most ticked requests one export takes (a page holds 100 at most). */
export const MAX_SELECTED = 500;
const ID = /^[a-z0-9]{1,40}$/i;

/**
 * What an export address asks for: the scope (the current view unless `scope` says otherwise), the
 * list query to read (just "every request" for all data), and the ticked ids (selected only).
 */
export function exportRequestOf(sp: URLSearchParams): { scope: ExportScope; query: Record<string, string>; ids: string[] } {
  const raw = sp.get("scope");
  const scope: ExportScope = raw === "all" || raw === "selected" ? raw : "view";
  const query = scope === "all" ? { view: "all" } : Object.fromEntries([...sp.entries()].filter(([k]) => k !== "scope" && k !== "ids"));
  const ids = scope === "selected" ? [...new Set(sp.getAll("ids").filter((id) => ID.test(id)))].slice(0, MAX_SELECTED) : [];
  return { scope, query, ids };
}

/** The export address for a scope, from the current view's list query ("?..." or ""). */
export function exportHref(scope: ExportScope, viewQuery: string, ids: readonly string[] = []): string {
  if (scope === "all") return "/requests/export?scope=all";
  if (scope === "view") return `/requests/export${viewQuery}`;
  const sp = new URLSearchParams(viewQuery.replace(/^\?/, ""));
  sp.set("scope", "selected");
  for (const id of ids.slice(0, MAX_SELECTED)) sp.append("ids", id);
  return `/requests/export?${sp.toString()}`;
}
