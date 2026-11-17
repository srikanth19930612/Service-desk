// Phase 209: the release list's sorts that are worked out per release rather than by the database,
// as the reference's Table Settings offer them and as Phase 208 did for changes: by a person or a
// pick list (empty last whichever way, which the database cannot do), and by stage in the order
// releases go through them. Pure: the server reads what a sort needs (sort-ids.ts) and this puts
// the releases in order.
import { isRankedSort, RANK_ID } from "@/lib/changes/sort";
import type { SortDir, SortValue } from "@/lib/list-table";
import { sortedIdsBy } from "@/lib/list-table";
import { RELEASE_STAGES } from "./stages";

export const RELEASE_COMPUTED_SORTS = [
  "category",
  "closureCode",
  "engineer",
  "group",
  "impact",
  "item",
  "manager",
  "priority",
  "reason",
  "requester",
  "risk",
  "site",
  "stage",
  "subCategory",
  "template",
  "type",
  "urgency",
] as const;
export type ReleaseComputedSort = (typeof RELEASE_COMPUTED_SORTS)[number];
export const isReleaseComputedSort = (v: unknown): v is ReleaseComputedSort => typeof v === "string" && (RELEASE_COMPUTED_SORTS as readonly string[]).includes(v);

/** Releases a worked-out sort looks through at most (the view's newest). */
export const RELEASE_SORT_CANDIDATES = 5000;

/**
 * Sorted by the name of a record the release points to. Priority, impact, urgency and risk follow
 * their order in Setup instead, as on changes (the same pick lists: RANKED_SORTS).
 */
export const RELEASE_NAMED_SORTS = ["category", "closureCode", "engineer", "group", "item", "manager", "reason", "requester", "site", "subCategory", "template", "type"] as const;
export type ReleaseNamedSort = (typeof RELEASE_NAMED_SORTS)[number];
export const isReleaseNamedSort = (v: string): v is ReleaseNamedSort => (RELEASE_NAMED_SORTS as readonly string[]).includes(v);

export type ReleaseSortRow = {
  id: string;
  number: number;
  stage?: string;
  priorityId?: string | null;
  impactId?: string | null;
  urgencyId?: string | null;
  riskId?: string | null;
} & Partial<Record<ReleaseNamedSort, { name: string } | null>>;

/** What a worked-out sort needs besides the release: the pick list's order. */
export type ReleaseSortContext = { ranks?: Map<string, number> };

/** What a release is sorted by. */
export function releaseSortValue(key: ReleaseComputedSort, row: ReleaseSortRow, ctx: ReleaseSortContext = {}): SortValue {
  if (key === "stage") {
    const at = RELEASE_STAGES.findIndex((s) => s.key === row.stage);
    return at < 0 ? null : at;
  }
  if (isRankedSort(key)) {
    const id = row[RANK_ID[key]];
    return id ? (ctx.ranks?.get(id) ?? null) : null;
  }
  return row[key]?.name?.trim() || null;
}

/** The releases' ids in a worked-out sort: empty last whichever way, ties newest first. */
export function sortedReleaseIds(key: ReleaseComputedSort, dir: SortDir, rows: ReleaseSortRow[], ctx: ReleaseSortContext = {}): string[] {
  return sortedIdsBy(
    rows.map((r) => ({ id: r.id, number: r.number, value: releaseSortValue(key, r, ctx) })),
    dir,
  );
}

/**
 * The Linked release column, in the reference's words: the release this one is part of ("Linked
 * to RL-1") and how many are part of it ("3 releases linked"); a release can be both, as sub
 * releases can have their own.
 */
export function linkedReleaseLabel(linked: { parent: number | null; subs: number } | undefined, prefix: string): string | null {
  if (!linked) return null;
  const parts = [linked.parent !== null ? `Linked to ${prefix}${linked.parent}` : null, linked.subs > 0 ? `${linked.subs} ${linked.subs === 1 ? "release" : "releases"} linked` : null];
  const text = parts.filter(Boolean).join(" · ");
  return text || null;
}
