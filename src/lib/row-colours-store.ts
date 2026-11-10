// Each person's row colours, kept on their own user record next to their columns.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { rowColoursOf, withRowColours, type RowColourList, type RowColourPrefs } from "@/lib/row-colours";

/** This person's row colours on a list. */
export async function rowColoursFor(userId: string, list: RowColourList) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { rowColours: true } });
  return rowColoursOf(user?.rowColours, list);
}

/** Saves this person's row colours on one list (a function gets the current ones); null puts the list back to no colours. */
export async function saveRowColours(userId: string, list: RowColourList, next: RowColourPrefs | null | ((current: RowColourPrefs) => RowColourPrefs)) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { rowColours: true } });
  const value = typeof next === "function" ? next(rowColoursOf(user?.rowColours, list)) : next;
  await db.user.update({ where: { id: userId }, data: { rowColours: withRowColours(user?.rowColours, list, value) as Prisma.InputJsonValue } });
}
