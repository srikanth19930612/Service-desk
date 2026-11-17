// Phase 211: the project list's sorts that are worked out per project rather than by the database,
// as the reference's Table Settings offer them and as Phases 208 to 210 did for changes, releases
// and problems: by a person or a pick list (empty last whichever way, which the database cannot
// do), and by % completed, actual hours and actual cost, which are worked out from the tasks and
// the time logged (Phase 175 left them out for that reason). Pure: the server reads what a sort
// needs (sort-ids.ts), works out those three figures, and this puts the projects in order.
import type { SortDir, SortValue } from "@/lib/list-table";
import { sortedIdsBy } from "@/lib/list-table";

export const PROJECT_COMPUTED_SORTS = ["percent", "actualCost", "actualHours", "createdBy", "department", "owner", "priority", "requester", "site", "template", "type"] as const;
export type ProjectComputedSort = (typeof PROJECT_COMPUTED_SORTS)[number];
export const isProjectComputedSort = (v: unknown): v is ProjectComputedSort => typeof v === "string" && (PROJECT_COMPUTED_SORTS as readonly string[]).includes(v);

/** Projects a worked-out sort looks through at most (the view's newest). */
export const PROJECT_SORT_CANDIDATES = 5000;

/** Sorted by the name of a record the project points to. Priority follows its order in Setup instead. */
export const PROJECT_NAMED_SORTS = ["department", "owner", "requester", "site", "template", "type"] as const;
export type ProjectNamedSort = (typeof PROJECT_NAMED_SORTS)[number];
export const isProjectNamedSort = (v: string): v is ProjectNamedSort => (PROJECT_NAMED_SORTS as readonly string[]).includes(v);

/** The figures worked out per project, as the project's page shows them; null where it shows none. */
export type ProjectFigures = { percent: number; hours: number | null; cost: number | null };

export type ProjectSortRow = {
  id: string;
  number: number;
  priorityId?: string | null;
  /** The creator's name (Created by is not a relation here). */
  creator?: string | null;
  figures?: ProjectFigures;
} & Partial<Record<ProjectNamedSort, { name: string } | null>>;

/** What a worked-out sort needs besides the project: the priorities' order. */
export type ProjectSortContext = { ranks?: Map<string, number> };

/**
 * A project's actual hours and cost, as its page shows them: the time logged on it (none logged:
 * nothing), and the cost worked out at closure when there is one, else the cost logged.
 */
export function projectActualFigures(stored: { actualCost: { toString(): string } | null }, logged: { entries: number; minutes: number; cost: number } | undefined): { hours: number | null; cost: number | null } {
  const any = Boolean(logged && logged.entries > 0);
  return {
    hours: any ? Math.round((logged!.minutes / 60) * 10) / 10 : null,
    cost: stored.actualCost !== null ? Number(stored.actualCost.toString()) : any ? Math.round(logged!.cost * 100) / 100 : null,
  };
}

/** What a project is sorted by. */
export function projectSortValue(key: ProjectComputedSort, row: ProjectSortRow, ctx: ProjectSortContext = {}): SortValue {
  switch (key) {
    case "percent":
      return row.figures?.percent ?? null;
    case "actualHours":
      return row.figures?.hours ?? null;
    case "actualCost":
      return row.figures?.cost ?? null;
    case "createdBy":
      return row.creator?.trim() || null;
    case "priority":
      return row.priorityId ? (ctx.ranks?.get(row.priorityId) ?? null) : null;
    default:
      return row[key]?.name?.trim() || null;
  }
}

/** The projects' ids in a worked-out sort: empty last whichever way, ties newest first. */
export function sortedProjectIds(key: ProjectComputedSort, dir: SortDir, rows: ProjectSortRow[], ctx: ProjectSortContext = {}): string[] {
  return sortedIdsBy(
    rows.map((r) => ({ id: r.id, number: r.number, value: projectSortValue(key, r, ctx) })),
    dir,
  );
}
