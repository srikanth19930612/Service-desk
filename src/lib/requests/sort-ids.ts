// Phase 213: the ids of the requests a list shows, in a sort worked out per request (sort.ts).
// Server only.
import type { Prisma } from "@/generated/prisma/client";
import { isRankedSort, RANK_ID, RANKED_SORTS } from "@/lib/changes/sort";
import { db } from "@/lib/db";
import type { SortDir } from "@/lib/list-table";
import { sortedByField, type ListFieldDef } from "@/lib/list-fields";
import { pickListRanks } from "@/lib/pick-list-ranks";
import { REQUEST_SORT_CANDIDATES, sortedRequestIds, type RequestComputedSort, type RequestSortContext, type RequestSortRow } from "./sort";

/** Phase 216: the request's active additional fields, in Setup's order (they are columns and sorts of the list). */
export async function requestFieldDefs(): Promise<ListFieldDef[]> {
  return db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { key: true, label: true, type: true, options: true } });
}

/** Phase 216: the newest `limit` requests `where` picks, in an additional field's order (empty last). */
export async function requestFieldSortIds(where: Prisma.RequestWhereInput, def: ListFieldDef, dir: SortDir, limit = REQUEST_SORT_CANDIDATES): Promise<string[]> {
  const rows = await db.request.findMany({ where, orderBy: { number: "desc" }, take: limit, select: { id: true, number: true, customFields: true } });
  return sortedByField(def, dir, rows);
}

/** The newest `limit` requests `where` picks, in the sort, reading only what it needs. */
export async function requestSortIds(where: Prisma.RequestWhereInput, key: RequestComputedSort, dir: SortDir, limit = REQUEST_SORT_CANDIDATES): Promise<string[]> {
  const select: Prisma.RequestSelect = { id: true, number: true };
  if (key === "serviceCategory") select.template = { select: { name: true, serviceCategory: { select: { name: true } } } };
  else if (isRankedSort(key)) select[RANK_ID[key] as "priorityId" | "impactId" | "urgencyId"] = true;
  else select[key] = { select: { name: true } };
  const rows = (await db.request.findMany({ where, orderBy: { number: "desc" }, take: limit, select })) as unknown as RequestSortRow[];
  const ctx: RequestSortContext = isRankedSort(key) ? { ranks: await pickListRanks(RANKED_SORTS[key]) } : {};
  return sortedRequestIds(key, dir, rows, ctx);
}
