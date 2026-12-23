// Phase 213: the request list's Table Settings, as the reference has them: sort by any of its
// columns that has a field here, either way. Dates, the number, the subject and the status sort in
// the database; people and pick lists are worked out per request (empty last whichever way, as on
// the change, release, problem and project lists), with priority, impact and urgency in their
// Setup order. Pure: the server reads what a sort needs (sort-ids.ts).
import { isRankedSort, RANK_ID } from "@/lib/changes/sort";
import type { SortColumn, SortDir, SortValue } from "@/lib/list-table";
import { sortedIdsBy, sortDirOf, sortKeyOf } from "@/lib/list-table";

/** The columns the list sorts by, in the order Table settings lists them. */
export const REQUEST_SORTS = {
  id: { label: "ID", field: "number" },
  subject: { label: "Subject", field: "subject" },
  created: { label: "Created date", field: "createdAt" },
  dueBy: { label: "Due by date", field: "resolutionDueAt", nullable: true },
  responseDue: { label: "Response due date", field: "responseDueAt", nullable: true },
  responded: { label: "Responded time", field: "firstRespondedAt", nullable: true },
  resolved: { label: "Resolved time", field: "resolvedAt", nullable: true },
  completed: { label: "Completed time", field: "closedAt", nullable: true },
  lastUpdated: { label: "Last updated time", field: "lastActivityAt" },
  status: { label: "Status", field: "status.name" },
  category: { label: "Category", field: "category" },
  createdBy: { label: "Created by", field: "createdBy" },
  customer: { label: "Customer", field: "customer" },
  serviceContract: { label: "Service contract", field: "serviceContract" },
  department: { label: "Department", field: "department" },
  group: { label: "Group", field: "group" },
  impact: { label: "Impact", field: "impact" },
  item: { label: "Item", field: "item" },
  level: { label: "Level", field: "level" },
  mode: { label: "Mode", field: "mode" },
  priority: { label: "Priority", field: "priority" },
  requestType: { label: "Request type", field: "requestType" },
  requester: { label: "Requester name", field: "requester" },
  serviceCategory: { label: "Service category", field: "serviceCategory" },
  site: { label: "Site", field: "site" },
  sla: { label: "SLA", field: "sla" },
  subCategory: { label: "Sub category", field: "subCategory" },
  technician: { label: "Technician", field: "technician" },
  template: { label: "Template", field: "template" },
  urgency: { label: "Urgency", field: "urgency" },
  // Phase 228: the reference's sorts that Phase 213 found nothing behind, now there is.
  editor: { label: "Editor", field: "editor" },
  lastUpdatedBy: { label: "Last updated by", field: "lastUpdatedBy" },
  maintenance: { label: "Maintenance", field: "maintenance" },
  project: { label: "Project ID", field: "project" },
  totalCost: { label: "Total cost", field: "totalCost" },
} satisfies Record<string, SortColumn>;
export type RequestSortKey = keyof typeof REQUEST_SORTS;

/** Sorted by the name of a record the request points to. */
export const REQUEST_NAMED_SORTS = ["category", "createdBy", "customer", "department", "editor", "group", "item", "level", "mode", "requestType", "requester", "serviceContract", "site", "sla", "subCategory", "technician", "template"] as const;
export type RequestNamedSort = (typeof REQUEST_NAMED_SORTS)[number];
export const isRequestNamedSort = (v: string): v is RequestNamedSort => (REQUEST_NAMED_SORTS as readonly string[]).includes(v);

/**
 * Phase 228: sorted by something kept in another table, looked up per request (sort-ids.ts): who last
 * updated it (its history), the maintenance schedule that raised it, the project it is linked to (the
 * lowest number), and its total cost (its worklogs' cost and other charges).
 */
export const REQUEST_LOOKED_UP_SORTS = ["lastUpdatedBy", "maintenance", "project", "totalCost"] as const;
export type RequestLookedUpSort = (typeof REQUEST_LOOKED_UP_SORTS)[number];
export const isRequestLookedUpSort = (v: string): v is RequestLookedUpSort => (REQUEST_LOOKED_UP_SORTS as readonly string[]).includes(v);

/** Worked out per request rather than by the database. */
export const REQUEST_COMPUTED_SORTS = [...REQUEST_NAMED_SORTS, ...REQUEST_LOOKED_UP_SORTS, "impact", "priority", "serviceCategory", "urgency"] as const;
export type RequestComputedSort = (typeof REQUEST_COMPUTED_SORTS)[number];
export const isRequestComputedSort = (v: unknown): v is RequestComputedSort => typeof v === "string" && (REQUEST_COMPUTED_SORTS as readonly string[]).includes(v);

/** Requests a worked-out sort looks through at most (the view's newest). */
export const REQUEST_SORT_CANDIDATES = 5000;

/**
 * The list's older sorts (before Phase 213), still read from saved views and links: each is a
 * column and a way. "newest" is the list's own order (no column).
 */
export const LEGACY_REQUEST_SORTS: Record<string, { sort: RequestSortKey; dir: SortDir } | null> = {
  newest: null,
  oldest: { sort: "created", dir: "asc" },
  due: { sort: "dueBy", dir: "asc" },
  updated: { sort: "lastUpdated", dir: "desc" },
  number: { sort: "id", dir: "desc" },
};

/**
 * Phase 216: an additional field's sort key, `cf.<key>` (the custom view key form). The address only
 * checks its form; the page sorts by it while the field is active, else the list's own order.
 */
export type RequestFieldSortKey = `cf.${string}`;
const FIELD_SORT = /^cf\.[a-z][a-z0-9_]{0,39}$/;
export const isRequestFieldSort = (v: unknown): v is RequestFieldSortKey => typeof v === "string" && FIELD_SORT.test(v);

/** The sort in an address: a column and a way, an older sort's equivalent, or none (newest first). */
export function requestSortOf(rawSort: unknown, rawDir: unknown): { sort: RequestSortKey | RequestFieldSortKey | null; dir: SortDir } {
  const column = sortKeyOf(REQUEST_SORTS, rawSort) ?? (isRequestFieldSort(rawSort) ? rawSort : null);
  if (column) return { sort: column, dir: sortDirOf(rawDir) ?? "desc" };
  const legacy = typeof rawSort === "string" && Object.hasOwn(LEGACY_REQUEST_SORTS, rawSort) ? LEGACY_REQUEST_SORTS[rawSort] : null;
  return legacy ?? { sort: null, dir: "desc" };
}

export type RequestSortRow = {
  id: string;
  number: number;
  priorityId?: string | null;
  impactId?: string | null;
  urgencyId?: string | null;
  template?: { name: string; serviceCategory?: { name: string } | null } | null;
  /** Phase 228: the value looked up in another table (a name, a project number, a cost), or none. */
  looked?: SortValue;
} & Partial<Record<Exclude<RequestNamedSort, "template">, { name: string } | null>>;

/** What a worked-out sort needs besides the request: the pick list's order. */
export type RequestSortContext = { ranks?: Map<string, number> };

/** What a request is sorted by. */
export function requestSortValue(key: RequestComputedSort, row: RequestSortRow, ctx: RequestSortContext = {}): SortValue {
  if (isRequestLookedUpSort(key)) return row.looked ?? null;
  if (key === "serviceCategory") return row.template?.serviceCategory?.name?.trim() || null;
  if (key === "template") return row.template?.name?.trim() || null;
  if (isRankedSort(key)) {
    const id = row[RANK_ID[key] as "priorityId" | "impactId" | "urgencyId"];
    return id ? (ctx.ranks?.get(id) ?? null) : null;
  }
  return row[key]?.name?.trim() || null;
}

/** The requests' ids in a worked-out sort: empty last whichever way, ties newest first. */
export function sortedRequestIds(key: RequestComputedSort, dir: SortDir, rows: RequestSortRow[], ctx: RequestSortContext = {}): string[] {
  return sortedIdsBy(
    rows.map((r) => ({ id: r.id, number: r.number, value: requestSortValue(key, r, ctx) })),
    dir,
  );
}
