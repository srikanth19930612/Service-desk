// Phase 208: the ids of the changes a list shows, in a sort worked out per change (sort.ts). It
// looks through the newest CHANGE_SORT_CANDIDATES changes the list picks, reading only what the
// sort needs. Server only.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { SortDir } from "@/lib/list-table";
import { APPROVED_CHANGE } from "./list";
import { CHANGE_SORT_CANDIDATES, isNamedSort, isRankedSort, isStageDateSort, RANK_ID, RANKED_SORTS, sortedChangeIds, STAGE_DATE_SORTS, type ChangeComputedSort, type ChangeSortContext, type ChangeSortRow } from "./sort";

/** Changes raised by maintenance schedules (MaintenanceRun rows; the change may since be deleted). */
export async function maintenanceChangeIds() {
  const runs = await db.maintenanceRun.findMany({ where: { recordType: "CHANGE", recordId: { not: null } }, select: { recordId: true }, distinct: ["recordId"] });
  return runs.map((r) => r.recordId!);
}

/** The changes `where` picks that are approved (the Phase 172 rule). */
export async function approvedChangeIds(where: Prisma.ChangeWhereInput) {
  return new Set((await db.change.findMany({ where: { AND: [where, APPROVED_CHANGE] }, select: { id: true } })).map((c) => c.id));
}

/** A pick list's entries in their Setup order (then by name), as positions. */
async function ranksOf(model: (typeof RANKED_SORTS)[keyof typeof RANKED_SORTS]) {
  const order = [{ sortOrder: "asc" as const }, { name: "asc" as const }];
  const select = { id: true } as const;
  const rows =
    model === "priority"
      ? await db.priority.findMany({ orderBy: order, select })
      : model === "impact"
        ? await db.impact.findMany({ orderBy: order, select })
        : model === "urgency"
          ? await db.urgency.findMany({ orderBy: order, select })
          : await db.changeRisk.findMany({ orderBy: order, select });
  return new Map(rows.map((r, i) => [r.id, i]));
}

export async function changeSortIds(where: Prisma.ChangeWhereInput, key: ChangeComputedSort, dir: SortDir): Promise<string[]> {
  const select: Prisma.ChangeSelect = { id: true, number: true };
  if (key === "stage") select.stage = true;
  else if (isNamedSort(key)) select[key] = { select: { name: true } };
  else if (isRankedSort(key)) select[RANK_ID[key]] = true;
  else if (isStageDateSort(key)) select.stageSchedules = { where: { stage: STAGE_DATE_SORTS[key].stage }, select: { stage: true, scheduledStart: true, scheduledEnd: true, actualStart: true, actualEnd: true } };
  const rows = (await db.change.findMany({ where, orderBy: { number: "desc" }, take: CHANGE_SORT_CANDIDATES, select })) as unknown as ChangeSortRow[];
  const ctx: ChangeSortContext = {};
  if (key === "approval") ctx.approved = await approvedChangeIds(where);
  if (key === "maintenance") ctx.maintenance = new Set(await maintenanceChangeIds());
  if (isRankedSort(key)) ctx.ranks = await ranksOf(RANKED_SORTS[key]);
  return sortedChangeIds(key, dir, rows, ctx);
}
