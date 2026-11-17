// Phase 209: the ids of the releases a list shows, in a sort worked out per release (sort.ts), and
// the Linked release column of a page's rows. Server only.
import type { Prisma } from "@/generated/prisma/client";
import { isRankedSort, RANK_ID, RANKED_SORTS } from "@/lib/changes/sort";
import { db } from "@/lib/db";
import type { SortDir } from "@/lib/list-table";
import { pickListRanks } from "@/lib/pick-list-ranks";
import { RELEASE_SORT_CANDIDATES, sortedReleaseIds, type ReleaseComputedSort, type ReleaseSortContext, type ReleaseSortRow } from "./sort";

/** The newest RELEASE_SORT_CANDIDATES releases `where` picks, in the sort, reading only what it needs. */
export async function releaseSortIds(where: Prisma.ReleaseWhereInput, key: ReleaseComputedSort, dir: SortDir): Promise<string[]> {
  const select: Prisma.ReleaseSelect = { id: true, number: true };
  if (key === "stage") select.stage = true;
  else if (isRankedSort(key)) select[RANK_ID[key]] = true;
  else select[key] = { select: { name: true } };
  const rows = (await db.release.findMany({ where, orderBy: { number: "desc" }, take: RELEASE_SORT_CANDIDATES, select })) as unknown as ReleaseSortRow[];
  const ctx: ReleaseSortContext = isRankedSort(key) ? { ranks: await pickListRanks(RANKED_SORTS[key]) } : {};
  return sortedReleaseIds(key, dir, rows, ctx);
}

/**
 * Each row's parent release and how many releases are part of it, counting only releases the
 * person may see (`scope`, which leaves the trash out), as the release's Sub releases tab does.
 */
export async function linkedReleases(scope: Prisma.ReleaseWhereInput, rows: { id: string; parentId: string | null }[]): Promise<Map<string, { parent: number | null; subs: number }>> {
  const out = new Map<string, { parent: number | null; subs: number }>();
  if (!rows.length) return out;
  const parentIds = [...new Set(rows.map((r) => r.parentId).filter((id): id is string => Boolean(id)))];
  const [parents, subs] = await Promise.all([
    parentIds.length ? db.release.findMany({ where: { AND: [scope, { id: { in: parentIds } }] }, select: { id: true, number: true } }) : [],
    db.release.groupBy({ by: ["parentId"], where: { AND: [scope, { parentId: { in: rows.map((r) => r.id) } }] }, _count: { _all: true } }),
  ]);
  const numberOf = new Map(parents.map((p) => [p.id, p.number]));
  const subsOf = new Map(subs.map((s) => [s.parentId, s._count._all]));
  for (const r of rows) out.set(r.id, { parent: r.parentId ? (numberOf.get(r.parentId) ?? null) : null, subs: subsOf.get(r.id) ?? 0 });
  return out;
}
