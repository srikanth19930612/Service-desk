// Phase 193: each person's refresh frequency per list, kept on their own user record; Phase 214:
// and their display density per list.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { densityFor, withDensity, type DensityList, type ListDensity } from "@/lib/list-density";
import { refreshFor, withRefresh, type RefreshList, type RefreshMinutes } from "@/lib/list-refresh";

/** This person's row spacing for a list (Comfort unless they chose Compact). */
export async function listDensityFor(userId: string, list: DensityList): Promise<ListDensity> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { listDensity: true } });
  return densityFor(user?.listDensity, list);
}

/** Saves this person's choice for one list, under their row's lock as the refresh frequency is. */
export async function saveListDensity(userId: string, list: DensityList, density: ListDensity) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
    const user = await tx.user.findUnique({ where: { id: userId }, select: { listDensity: true } });
    if (!user) return;
    await tx.user.update({ where: { id: userId }, data: { listDensity: withDensity(user.listDensity, list, density) as Prisma.InputJsonValue } });
  });
}

/** How often this person's list reloads itself, in minutes (0: never). */
export async function listRefreshFor(userId: string, list: RefreshList): Promise<RefreshMinutes> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { listRefresh: true } });
  return refreshFor(user?.listRefresh, list);
}

/** Saves this person's choice for one list, under their row's lock so two lists saved at once both stay. */
export async function saveListRefresh(userId: string, list: RefreshList, minutes: RefreshMinutes) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
    const user = await tx.user.findUnique({ where: { id: userId }, select: { listRefresh: true } });
    if (!user) return;
    await tx.user.update({ where: { id: userId }, data: { listRefresh: withRefresh(user.listRefresh, list, minutes) as Prisma.InputJsonValue } });
  });
}
