// Each person's Activities board arrangement, kept on their own user record.
import type { Prisma } from "@/generated/prisma/client";
import type { GroupBy } from "@/lib/activity-queue";
import { type BoardPrefs, boardPrefsOf, withBoardPrefs } from "@/lib/board-columns";
import { db } from "@/lib/db";

export async function boardPrefsFor(userId: string, group: GroupBy): Promise<BoardPrefs> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { boardColumns: true } });
  return boardPrefsOf(user?.boardColumns, group);
}

/** Saves one grouping's arrangement (a change of it, from the current one); null goes back to the standard columns. */
export async function saveBoardPrefs(userId: string, group: GroupBy, next: BoardPrefs | null | ((current: BoardPrefs) => BoardPrefs)) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { boardColumns: true } });
  const value = typeof next === "function" ? next(boardPrefsOf(user?.boardColumns, group)) : next;
  await db.user.update({ where: { id: userId }, data: { boardColumns: withBoardPrefs(user?.boardColumns, group, value) as Prisma.InputJsonValue } });
}
