// Phase 409: each person's arrangement of the request board's columns (pinned first, then their
// order), per grouping, kept on their own user record beside their Activities board's.
import type { Prisma } from "@/generated/prisma/client";
import { type BoardPrefs, requestBoardPrefsOf, withRequestBoardPrefs } from "@/lib/board-columns";
import { db } from "@/lib/db";
import type { BoardBy } from "./board";

export async function requestBoardPrefsFor(userId: string, by: BoardBy): Promise<BoardPrefs> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { boardColumns: true } });
  return requestBoardPrefsOf(user?.boardColumns, by);
}

/** Saves one grouping's arrangement (or a change of the current one); null goes back to the standard columns. */
export async function saveRequestBoardPrefs(userId: string, by: BoardBy, next: BoardPrefs | null | ((current: BoardPrefs) => BoardPrefs)) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { boardColumns: true } });
  const value = typeof next === "function" ? next(requestBoardPrefsOf(user?.boardColumns, by)) : next;
  await db.user.update({ where: { id: userId }, data: { boardColumns: withRequestBoardPrefs(user?.boardColumns, by, value) as Prisma.InputJsonValue } });
}
