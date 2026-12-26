// Phase 356: what the portal's request list reads and keeps for its controls: each person's columns
// (their user record's listColumns, under the list's own key, as the console's lists) and the rows
// of a page in the chosen order. Server only.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { chosenColumns, columnsOf, type ListColumn } from "@/lib/list-columns";
import { saveListColumns } from "@/lib/list-columns-store";
import { inIdOrder, orderFor, sortedIdsBy, type SortDir } from "@/lib/list-table";
import { portalStatus } from "@/lib/portal";
import { PORTAL_REQUEST_LIST, PORTAL_SORTS, portalLayoutColumns, type PortalSort, type PortalSortKey } from "@/lib/portal-request-list";
import { portalRequestPageOf } from "@/lib/portal-request-page";
import { REQUEST_SORT_CANDIDATES } from "@/lib/requests/sort";
import { requestSortIds } from "@/lib/requests/sort-ids";
import { getSetting } from "@/lib/settings";

/** The columns the requester's request page adds to the list's own, as the page is laid out now. */
export async function portalExtraColumns(): Promise<ListColumn[]> {
  return portalLayoutColumns(portalRequestPageOf((await getSetting("portalRequestPage")).layout).properties);
}

/**
 * One person's columns: every column they are offered, the ones they see in their order, and
 * whether they ever chose (until then the list is as it was before it had a chooser).
 */
export async function portalListColumns(userId: string): Promise<{ extra: ListColumn[]; offered: ListColumn[]; shown: ListColumn[]; chosen: boolean }> {
  const [extra, user] = await Promise.all([portalExtraColumns(), db.user.findUnique({ where: { id: userId }, select: { listColumns: true } })]);
  const saved = user?.listColumns;
  const mine = saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, unknown>)[PORTAL_REQUEST_LIST] : undefined;
  return { extra, offered: columnsOf(PORTAL_REQUEST_LIST, extra), shown: chosenColumns(PORTAL_REQUEST_LIST, saved, extra), chosen: Array.isArray(mine) };
}

/** Saves the person's columns, kept to what they are offered now; null goes back to the list as it was. */
export async function savePortalListColumns(userId: string, picked: string[] | null) {
  await saveListColumns(userId, PORTAL_REQUEST_LIST, picked, await portalExtraColumns());
}

/** The columns that show the name of a record the request points to. */
const NAMED_COLUMNS = ["priority", "group", "site", "category", "subCategory", "item", "impact", "urgency", "level", "mode", "sla", "department", "createdBy", "template", "editor"] as const;
type NamedColumn = (typeof NAMED_COLUMNS)[number];

/** A row of the list: the request, with only what its shown columns need read beside it. */
export type PortalListRow = Prisma.RequestGetPayload<{ include: { status: true; technician: { select: { name: true } }; requester: { select: { name: true } } } }> &
  Partial<Record<NamedColumn, { name: string } | null>> & { _count?: { attachments: number } };

function includeFor(columns: readonly string[]): Prisma.RequestInclude {
  const include: Record<string, unknown> = { status: true, technician: { select: { name: true } }, requester: { select: { name: true } } };
  for (const k of NAMED_COLUMNS) if (columns.includes(k)) include[k] = { select: { name: true } };
  // The files on the request itself, as its page counts them (not those of its messages).
  if (columns.includes("attachments")) include._count = { select: { attachments: { where: { commentId: null, slot: null } } } };
  return include as Prisma.RequestInclude;
}

/** The newest requests `where` picks, by their status in the portal's words. */
async function statusSortIds(where: Prisma.RequestWhereInput, dir: SortDir): Promise<string[]> {
  const rows = await db.request.findMany({
    where,
    orderBy: { number: "desc" },
    take: REQUEST_SORT_CANDIDATES,
    select: { id: true, number: true, status: { select: { name: true, systemKey: true, statusType: true, stopTimer: true } } },
  });
  return sortedIdsBy(
    rows.map((r) => ({ id: r.id, number: r.number, value: portalStatus(r.status) })),
    dir,
  );
}

/**
 * One page of the list. `where` is everything the person may see in the view they are on, and the
 * only thing that picks rows: a sort orders those rows and reads nothing else. Without a sort the
 * list is in its own order, the last activity first.
 */
export async function portalRequestRows({
  where,
  sort,
  dir,
  page,
  size,
  columns,
}: {
  where: Prisma.RequestWhereInput;
  sort: PortalSortKey | null;
  dir: SortDir;
  page: number;
  size: number;
  /** The keys of the columns shown. */
  columns: readonly string[];
}): Promise<{ total: number; rows: PortalListRow[] }> {
  const include = includeFor(columns);
  const by: PortalSort | null = sort ? PORTAL_SORTS[sort] : null;
  // Worked out per request (names, pick lists in their Setup order, the status's wording): the ids
  // in order, among the view's newest, then the page's rows by id, still inside `where`.
  const sortedIds = by?.by === "name" ? await requestSortIds(where, by.as, dir) : by?.by === "status" ? await statusSortIds(where, dir) : null;
  if (sortedIds) {
    const pageIds = sortedIds.slice((page - 1) * size, page * size);
    const rows = pageIds.length ? await db.request.findMany({ where: { AND: [where, { id: { in: pageIds } }] }, include }) : [];
    return { total: sortedIds.length, rows: inIdOrder(pageIds, rows) as PortalListRow[] };
  }
  const orderBy = (by?.by === "field" ? orderFor({ label: "", field: by.field, nullable: by.nullable }, dir) : { lastActivityAt: "desc" }) as Prisma.RequestOrderByWithRelationInput | Prisma.RequestOrderByWithRelationInput[];
  const [total, rows] = await Promise.all([db.request.count({ where }), db.request.findMany({ where, orderBy, skip: (page - 1) * size, take: size, include })]);
  return { total, rows: rows as PortalListRow[] };
}
