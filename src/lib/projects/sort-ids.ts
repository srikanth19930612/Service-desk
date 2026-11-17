// Phase 211: the ids of the projects a list shows, in a sort worked out per project (sort.ts), and
// the actual hours and cost of a page's rows. Server only.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { SortDir } from "@/lib/list-table";
import { pickListRanks } from "@/lib/pick-list-ranks";
import { projectProgress } from "./service";
import { PROJECT_SORT_CANDIDATES, projectActualFigures, sortedProjectIds, type ProjectComputedSort, type ProjectSortContext, type ProjectSortRow } from "./sort";
import { LIVE_TASK } from "./trash";

/** The time logged on each project: entries, minutes and cost (labour and other charges). */
export async function loggedTime(projectIds: string[]): Promise<Map<string, { entries: number; minutes: number; cost: number }>> {
  if (!projectIds.length) return new Map();
  const sums = await db.timeEntry.groupBy({ by: ["projectId"], where: { projectId: { in: projectIds } }, _sum: { minutes: true, cost: true, otherCharges: true }, _count: { _all: true } });
  return new Map(
    sums.flatMap((s) => (s.projectId ? [[s.projectId, { entries: s._count._all, minutes: s._sum.minutes ?? 0, cost: Number(s._sum.cost ?? 0) + Number(s._sum.otherCharges ?? 0) }] as const] : [])),
  );
}

/** The newest PROJECT_SORT_CANDIDATES projects `where` picks, in the sort, reading only what it needs. */
export async function projectSortIds(where: Prisma.ProjectWhereInput, key: ProjectComputedSort, dir: SortDir): Promise<string[]> {
  const select: Prisma.ProjectSelect = { id: true, number: true };
  if (key === "percent") Object.assign(select, { percentComplete: true, tasks: { where: LIVE_TASK, select: { percent: true, estimatedHours: true } } });
  else if (key === "actualCost" || key === "actualHours") select.actualCost = true;
  else if (key === "createdBy") select.createdById = true;
  else if (key === "priority") select.priorityId = true;
  else select[key] = { select: { name: true } };
  const found = (await db.project.findMany({ where, orderBy: { number: "desc" }, take: PROJECT_SORT_CANDIDATES, select })) as unknown as (ProjectSortRow & {
    percentComplete?: number | null;
    tasks?: { percent: number; estimatedHours: number | null }[];
    actualCost?: { toString(): string } | null;
    createdById?: string | null;
  })[];
  let rows: ProjectSortRow[] = found;
  if (key === "percent") rows = found.map((p) => ({ ...p, figures: { percent: p.percentComplete ?? projectProgress(p.tasks ?? []), hours: null, cost: null } }));
  if (key === "actualCost" || key === "actualHours") {
    const logged = await loggedTime(found.map((p) => p.id));
    rows = found.map((p) => ({ ...p, figures: { percent: 0, ...projectActualFigures({ actualCost: p.actualCost ?? null }, logged.get(p.id)) } }));
  }
  if (key === "createdBy") {
    const ids = [...new Set(found.map((p) => p.createdById).filter((id): id is string => Boolean(id)))];
    const names = new Map((ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
    rows = found.map((p) => ({ ...p, creator: p.createdById ? (names.get(p.createdById) ?? null) : null }));
  }
  const ctx: ProjectSortContext = key === "priority" ? { ranks: await pickListRanks("priority") } : {};
  return sortedProjectIds(key, dir, rows, ctx);
}
