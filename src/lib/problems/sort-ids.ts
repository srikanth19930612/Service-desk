// Phase 210: the ids of the problems a list shows, in a sort worked out per problem (sort.ts), and
// the Changes and Requests columns of a page's rows. Server only.
import type { Prisma } from "@/generated/prisma/client";
import { isRankedSort, RANK_ID, RANKED_SORTS } from "@/lib/changes/sort";
import { db } from "@/lib/db";
import type { SortDir } from "@/lib/list-table";
import { pickListRanks } from "@/lib/pick-list-ranks";
import { PROBLEM_SORT_CANDIDATES, sortedProblemIds, type ProblemComputedSort, type ProblemSortContext, type ProblemSortRow } from "./sort";

/** The newest PROBLEM_SORT_CANDIDATES problems `where` picks, in the sort, reading only what it needs. */
export async function problemSortIds(where: Prisma.ProblemWhereInput, key: ProblemComputedSort, dir: SortDir): Promise<string[]> {
  const select: Prisma.ProblemSelect = { id: true, number: true };
  if (key === "status") select.status = true;
  else if (key === "approval") select.approvalStatus = true;
  else if (isRankedSort(key)) select[RANK_ID[key] as "priorityId" | "impactId" | "urgencyId"] = true;
  else select[key] = { select: { name: true } };
  const rows = (await db.problem.findMany({ where, orderBy: { number: "desc" }, take: PROBLEM_SORT_CANDIDATES, select })) as unknown as ProblemSortRow[];
  const ctx: ProblemSortContext = isRankedSort(key) ? { ranks: await pickListRanks(RANKED_SORTS[key]) } : {};
  return sortedProblemIds(key, dir, rows, ctx);
}

/**
 * How many changes and requests each problem has, counting only those the person may see (the
 * scopes, which leave the trash out), as the problem's own page counts them. No access to a
 * module: no count for it (null).
 */
export async function problemLinkCounts(
  ids: string[],
  scopes: { changes: Prisma.ChangeWhereInput | null; requests: Prisma.RequestWhereInput | null },
): Promise<{ changes: Map<string, number> | null; requests: Map<string, number> | null }> {
  const [changes, requests] = await Promise.all([
    scopes.changes && ids.length ? db.changeProblemLink.groupBy({ by: ["problemId"], where: { problemId: { in: ids }, change: scopes.changes }, _count: { _all: true } }) : null,
    scopes.requests && ids.length ? db.request.groupBy({ by: ["problemId"], where: { AND: [scopes.requests, { problemId: { in: ids } }] }, _count: { _all: true } }) : null,
  ]);
  return {
    changes: scopes.changes ? new Map((changes ?? []).map((c) => [c.problemId, c._count._all])) : null,
    requests: scopes.requests ? new Map((requests ?? []).flatMap((r) => (r.problemId ? [[r.problemId, r._count._all] as const] : []))) : null,
  };
}
