// Phase 356: the controls of the portal's request list, as the console's lists have them: sort by a
// column's head, a column chooser, rows per page and a display density. The columns are only what
// a requester is shown of a request: the list's own (list-columns.ts), then the properties an admin
// put on the requester's request page (portal-request-page.ts), so the list never names anything
// the request's own page keeps from requesters. A sort is taken only for a column the person is
// offered. Pure: the page, the saves and the tests share it.
import { LIST_COLUMN_SETS, type ListColumn } from "@/lib/list-columns";
import { sortDirOf, type SortColumn, type SortDir } from "@/lib/list-table";
import { PORTAL_PROPERTIES, type PortalProperty } from "@/lib/portal-request-page";
import type { RequestComputedSort } from "@/lib/requests/sort";

/** The list's key in each person's stored column choices and densities. */
export const PORTAL_REQUEST_LIST = "portalRequests" as const;

/** Rows per page: the console's choices, with the 20 the list always had. */
export const PORTAL_PAGE_SIZES = [10, 20, 25, 50, 75, 100] as const;
export const PORTAL_PAGE_SIZE = 20;

const OWN_KEYS = new Set<string>(LIST_COLUMN_SETS[PORTAL_REQUEST_LIST].columns.map((c) => c.key));
const PROPERTY_LABEL = new Map<string, string>(PORTAL_PROPERTIES);

/**
 * The columns the requester's request page adds to the list's own: each built-in property of the
 * page's layout, in the layout's order and under the page's label, off until picked. The request ID
 * is always shown, and additional fields ("cf.<key>") are not list columns.
 */
export function portalLayoutColumns(properties: readonly PortalProperty[]): ListColumn[] {
  return properties.filter((k) => k !== "requestId" && !OWN_KEYS.has(k) && PROPERTY_LABEL.has(k)).map((k) => ({ key: k, label: PROPERTY_LABEL.get(k)!, default: false }));
}

/**
 * How a column sorts: by a field in the database; by a name or a pick list's Setup order, worked out
 * per request as the console's list does (`as` is its sort there); or by the status in the portal's
 * words. `first` is the way a first click on the head sorts.
 */
export type PortalSort = { first: SortDir } & ({ by: "field"; field: string; nullable?: boolean } | { by: "name"; as: RequestComputedSort } | { by: "status" });

const named = (as: RequestComputedSort): PortalSort => ({ by: "name", as, first: "asc" });

/** Every sort of the list, by its column's key ("id" and "subject" are the columns always shown). */
export const PORTAL_SORTS = {
  id: { by: "field", field: "number", first: "desc" },
  subject: { by: "field", field: "subject", first: "asc" },
  requester: named("requester"),
  technician: named("technician"),
  status: { by: "status", first: "asc" },
  createdAt: { by: "field", field: "createdAt", first: "desc" },
  kind: { by: "field", field: "kind", first: "asc" },
  lastActivityAt: { by: "field", field: "lastActivityAt", first: "desc" },
  template: named("template"),
  priority: named("priority"),
  group: named("group"),
  site: named("site"),
  category: named("category"),
  subCategory: named("subCategory"),
  item: named("item"),
  impact: named("impact"),
  urgency: named("urgency"),
  level: named("level"),
  mode: named("mode"),
  sla: named("sla"),
  dueBy: { by: "field", field: "resolutionDueAt", nullable: true, first: "asc" },
  responseDueBy: { by: "field", field: "responseDueAt", nullable: true, first: "asc" },
  respondedAt: { by: "field", field: "firstRespondedAt", nullable: true, first: "desc" },
  resolvedAt: { by: "field", field: "resolvedAt", nullable: true, first: "desc" },
  closedAt: { by: "field", field: "closedAt", nullable: true, first: "desc" },
  createdBy: named("createdBy"),
  department: named("department"),
  editor: named("editor"),
} satisfies Record<string, PortalSort>;
export type PortalSortKey = keyof typeof PORTAL_SORTS;
export const isPortalSort = (v: unknown): v is PortalSortKey => typeof v === "string" && Object.hasOwn(PORTAL_SORTS, v);

/** What the list is in when no column is picked: the last activity, newest first. */
export const PORTAL_DEFAULT_SORT = { sort: "lastActivityAt", dir: "desc" } as const satisfies { sort: PortalSortKey; dir: SortDir };

/**
 * The sorts one person may use, in Table settings' order: ID and Subject, then each column they are
 * offered that sorts (Approval status and Attachments do not). A column the requester's request
 * page does not show is not among them, so the order of the rows cannot tell what it holds.
 */
export function portalSortsFor(offered: readonly ListColumn[]): Record<string, SortColumn> {
  const out: Record<string, SortColumn> = { id: { label: "ID", field: "id" }, subject: { label: "Subject", field: "subject" } };
  for (const c of offered) if (isPortalSort(c.key)) out[c.key] = { label: c.label, field: c.key };
  return out;
}

/** The sort in an address, kept to `sorts`; without a way, the column's first one. No column: the list's own order. */
export function portalSortOf(sorts: Record<string, SortColumn>, rawSort: unknown, rawDir: unknown): { sort: PortalSortKey | null; dir: SortDir } {
  if (!isPortalSort(rawSort) || !Object.hasOwn(sorts, rawSort)) return { sort: null, dir: "desc" };
  return { sort: rawSort, dir: sortDirOf(rawDir) ?? PORTAL_SORTS[rawSort].first };
}

/** The column and way the rows are in now (the list's own order reads as Last updated, newest first). */
const effective = (now: { sort: PortalSortKey | null; dir: SortDir }) => (now.sort ? { sort: now.sort, dir: now.dir } : PORTAL_DEFAULT_SORT);

/** Where a click on a column's head leads: its first way, or the other way when it sorts the list already. */
export function headSort(key: PortalSortKey, now: { sort: PortalSortKey | null; dir: SortDir }): { sort: PortalSortKey; dir: SortDir } {
  const at = effective(now);
  return at.sort === key ? { sort: key, dir: at.dir === "asc" ? "desc" : "asc" } : { sort: key, dir: PORTAL_SORTS[key].first };
}

/** A head's `aria-sort` and arrow: the way it sorts the list now, or null when another column does. */
export function headWay(key: string, now: { sort: PortalSortKey | null; dir: SortDir }): SortDir | null {
  const at = effective(now);
  return at.sort === key ? at.dir : null;
}

/** The sort and rows per page of an address, as the values that carry them to the next one. */
export function portalListKeep(sort: PortalSortKey | null, dir: SortDir, size: number): Record<string, string> {
  return { ...(sort ? { sort, dir } : {}), ...(size !== PORTAL_PAGE_SIZE ? { size: String(size) } : {}) };
}

/**
 * The same values out of a form's `keep` field (the custom view builder's Save), checked again: a
 * sort only by its form here, since the page keeps it to what the person is offered when it opens.
 */
export function portalListKeepOf(raw: unknown): Record<string, string> {
  const sp = new URLSearchParams(typeof raw === "string" ? raw.slice(0, 500) : "");
  const sort = sp.get("sort");
  const dir = sortDirOf(sp.get("dir"));
  const size = Number(sp.get("size"));
  return {
    ...(isPortalSort(sort) ? { sort, dir: dir ?? PORTAL_SORTS[sort].first } : {}),
    ...((PORTAL_PAGE_SIZES as readonly number[]).includes(size) && size !== PORTAL_PAGE_SIZE ? { size: String(size) } : {}),
  };
}
