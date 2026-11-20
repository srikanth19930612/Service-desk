// Phase 238: each person's Time Filter on the request list, kept on their user record as the
// Table settings' choices are (list-refresh-store.ts).
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { savedTimeFilterOf, withTimeFilter, type SavedTimeFilter } from "./time-filter";

/** This person's Time Filter on the request list (All unless they chose another). */
export async function requestTimeFilterFor(userId: string): Promise<SavedTimeFilter> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { listTimeFilter: true } });
  return savedTimeFilterOf(user?.listTimeFilter, "requests");
}

/** Saves this person's choice, under their row's lock so a choice saved at the same time on another list stays. */
export async function saveRequestTimeFilter(userId: string, key: SavedTimeFilter) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
    const user = await tx.user.findUnique({ where: { id: userId }, select: { listTimeFilter: true } });
    if (!user) return;
    await tx.user.update({ where: { id: userId }, data: { listTimeFilter: withTimeFilter(user.listTimeFilter, "requests", key) as Prisma.InputJsonValue } });
  });
}
