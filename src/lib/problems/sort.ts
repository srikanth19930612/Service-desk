// Phase 210: the problem list's sorts that are worked out per problem rather than by the database,
// as the reference's Table Settings offer them and as Phases 208 and 209 did for changes and
// releases: by a person or a pick list (empty last whichever way, which the database cannot do),
// and by status and approval status as the list shows them. Pure: the server reads what a sort
// needs (sort-ids.ts) and this puts the problems in order.
import { isRankedSort, RANK_ID } from "@/lib/changes/sort";
import type { SortDir, SortValue } from "@/lib/list-table";
import { sortedIdsBy } from "@/lib/list-table";
import { PROBLEM_APPROVAL_LABEL, PROBLEM_STATUS_LABEL, type ProblemStatusKey } from "./labels";

export const PROBLEM_COMPUTED_SORTS = [
  "approval",
  "category",
  "closureCode",
  "group",
  "impact",
  "item",
  "lifeCycle",
  "priority",
  "reportedBy",
  "site",
  "status",
  "subCategory",
  "technician",
  "template",
  "urgency",
] as const;
export type ProblemComputedSort = (typeof PROBLEM_COMPUTED_SORTS)[number];
export const isProblemComputedSort = (v: unknown): v is ProblemComputedSort => typeof v === "string" && (PROBLEM_COMPUTED_SORTS as readonly string[]).includes(v);

/** Problems a worked-out sort looks through at most (the view's newest). */
export const PROBLEM_SORT_CANDIDATES = 5000;

/**
 * Sorted by the name of a record the problem points to. Priority, impact and urgency follow their
 * order in Setup instead, as on changes and releases (RANKED_SORTS).
 */
export const PROBLEM_NAMED_SORTS = ["category", "closureCode", "group", "item", "lifeCycle", "reportedBy", "site", "subCategory", "technician", "template"] as const;
export type ProblemNamedSort = (typeof PROBLEM_NAMED_SORTS)[number];
export const isProblemNamedSort = (v: string): v is ProblemNamedSort => (PROBLEM_NAMED_SORTS as readonly string[]).includes(v);

export type ProblemSortRow = {
  id: string;
  number: number;
  status?: ProblemStatusKey;
  approvalStatus?: string;
  priorityId?: string | null;
  impactId?: string | null;
  urgencyId?: string | null;
} & Partial<Record<ProblemNamedSort, { name: string } | null>>;

/** What a worked-out sort needs besides the problem: the pick list's order. */
export type ProblemSortContext = { ranks?: Map<string, number> };

/** What a problem is sorted by. Status and approval status go by the words the list shows. */
export function problemSortValue(key: ProblemComputedSort, row: ProblemSortRow, ctx: ProblemSortContext = {}): SortValue {
  if (key === "status") return row.status ? PROBLEM_STATUS_LABEL[row.status].label : null;
  if (key === "approval") return row.approvalStatus ? (PROBLEM_APPROVAL_LABEL[row.approvalStatus] ?? row.approvalStatus) : null;
  if (isRankedSort(key)) {
    const id = row[RANK_ID[key] as "priorityId" | "impactId" | "urgencyId"];
    return id ? (ctx.ranks?.get(id) ?? null) : null;
  }
  return row[key]?.name?.trim() || null;
}

/** The problems' ids in a worked-out sort: empty last whichever way, ties newest first. */
export function sortedProblemIds(key: ProblemComputedSort, dir: SortDir, rows: ProblemSortRow[], ctx: ProblemSortContext = {}): string[] {
  return sortedIdsBy(
    rows.map((r) => ({ id: r.id, number: r.number, value: problemSortValue(key, r, ctx) })),
    dir,
  );
}
