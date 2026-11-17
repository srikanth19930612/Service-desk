// Phase 208: the change list's sorts that are worked out per change rather than by the database, as
// the reference's Table Settings offer them: by a pick list or a person (empty last whichever way,
// which the database cannot do), by stage in the order changes go through them, by approval status
// and maintenance, and by the UAT and Release stages' own dates (Phase 205, kept apart from the
// change). Pure: the server reads what a sort needs (sort-ids.ts) and this puts the changes in order.
import type { SortDir, SortValue } from "@/lib/list-table";
import { sortedIdsBy } from "@/lib/list-table";
import { CHANGE_STAGES } from "./stages";

export const CHANGE_COMPUTED_SORTS = [
  "approval",
  "category",
  "manager",
  "owner",
  "requester",
  "risk",
  "changeType",
  "closureCode",
  "group",
  "impact",
  "item",
  "maintenance",
  "priority",
  "reason",
  "releaseActualStart",
  "releaseActualEnd",
  "site",
  "stage",
  "subCategory",
  "template",
  "uatScheduledStart",
  "uatScheduledEnd",
  "uatActualStart",
  "uatActualEnd",
  "urgency",
] as const;
export type ChangeComputedSort = (typeof CHANGE_COMPUTED_SORTS)[number];
export const isChangeComputedSort = (v: unknown): v is ChangeComputedSort => typeof v === "string" && (CHANGE_COMPUTED_SORTS as readonly string[]).includes(v);

/** Changes a worked-out sort looks through at most (the view's newest). */
export const CHANGE_SORT_CANDIDATES = 5000;

/**
 * Pick lists sorted in their order in Setup, the order their pick lists show (our reading: the
 * reference's demo had too few changes to tell), with the model each is kept in. Other pick lists
 * and people go by name.
 */
export const RANKED_SORTS = { priority: "priority", impact: "impact", urgency: "urgency", risk: "changeRisk" } as const;
export type RankedSort = keyof typeof RANKED_SORTS;
export const isRankedSort = (v: string): v is RankedSort => Object.hasOwn(RANKED_SORTS, v);

/** Sorted by the name of a record the change points to. */
export const NAMED_SORTS = ["category", "manager", "owner", "requester", "changeType", "closureCode", "group", "item", "reason", "site", "subCategory", "template"] as const;
export type NamedSort = (typeof NAMED_SORTS)[number];
export const isNamedSort = (v: string): v is NamedSort => (NAMED_SORTS as readonly string[]).includes(v);

/** The UAT and Release stages' own dates (the Release stage keeps actual dates only, Phase 205). */
export const STAGE_DATE_SORTS = {
  uatScheduledStart: { stage: "uat", field: "scheduledStart" },
  uatScheduledEnd: { stage: "uat", field: "scheduledEnd" },
  uatActualStart: { stage: "uat", field: "actualStart" },
  uatActualEnd: { stage: "uat", field: "actualEnd" },
  releaseActualStart: { stage: "release", field: "actualStart" },
  releaseActualEnd: { stage: "release", field: "actualEnd" },
} as const;
export type StageDateSort = keyof typeof STAGE_DATE_SORTS;
export const isStageDateSort = (v: string): v is StageDateSort => Object.hasOwn(STAGE_DATE_SORTS, v);

type Dates = { scheduledStart: Date | null; scheduledEnd: Date | null; actualStart: Date | null; actualEnd: Date | null };
export type ChangeSortRow = {
  id: string;
  number: number;
  stage?: string;
  priorityId?: string | null;
  impactId?: string | null;
  urgencyId?: string | null;
  riskId?: string | null;
  stageSchedules?: (Dates & { stage: string })[];
} & Partial<Record<NamedSort, { name: string } | null>>;

/** What a worked-out sort needs besides the change: the pick list's order, approved and maintenance changes. */
export type ChangeSortContext = { ranks?: Map<string, number>; approved?: Set<string>; maintenance?: Set<string> };

/** "Approved" or "Not approved" (the Phase 172 rule), as the list's column shows it. */
export const approvalLabel = (approved: boolean) => (approved ? "Approved" : "Not approved");
/** "Yes" for a change a maintenance schedule raised (the Changes from maintenance view), else "No". */
export const maintenanceLabel = (raised: boolean) => (raised ? "Yes" : "No");

/** A stage's own date of a change, or null. */
export function stageDate(row: { stageSchedules?: (Dates & { stage: string })[] }, key: StageDateSort): Date | null {
  const { stage, field } = STAGE_DATE_SORTS[key];
  return row.stageSchedules?.find((s) => s.stage === stage)?.[field] ?? null;
}

/** The field of a change that holds its entry of a ranked pick list. */
export const RANK_ID = { priority: "priorityId", impact: "impactId", urgency: "urgencyId", risk: "riskId" } as const;

/** What a change is sorted by. */
export function changeSortValue(key: ChangeComputedSort, row: ChangeSortRow, ctx: ChangeSortContext = {}): SortValue {
  if (key === "approval") return approvalLabel(Boolean(ctx.approved?.has(row.id)));
  if (key === "maintenance") return maintenanceLabel(Boolean(ctx.maintenance?.has(row.id)));
  if (key === "stage") {
    const at = CHANGE_STAGES.findIndex((s) => s.key === row.stage);
    return at < 0 ? null : at;
  }
  if (isStageDateSort(key)) return stageDate(row, key)?.getTime() ?? null;
  if (isRankedSort(key)) {
    const id = row[RANK_ID[key]];
    return id ? (ctx.ranks?.get(id) ?? null) : null;
  }
  return row[key]?.name?.trim() || null;
}

/** The changes' ids in a worked-out sort: empty last whichever way, ties newest first. */
export function sortedChangeIds(key: ChangeComputedSort, dir: SortDir, rows: ChangeSortRow[], ctx: ChangeSortContext = {}): string[] {
  return sortedIdsBy(
    rows.map((r) => ({ id: r.id, number: r.number, value: changeSortValue(key, r, ctx) })),
    dir,
  );
}
