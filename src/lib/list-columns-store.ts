// Each person's column choices, kept on their own user record.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { chosenColumns, withColumns, type ColumnList } from "@/lib/list-columns";

/** The columns this person sees on a list. */
export async function listColumnsFor(userId: string, list: ColumnList) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { listColumns: true } });
  return chosenColumns(list, user?.listColumns);
}

/** Saves this person's columns for one list; null goes back to the list's defaults. */
export async function saveListColumns(userId: string, list: ColumnList, picked: string[] | null) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { listColumns: true } });
  await db.user.update({ where: { id: userId }, data: { listColumns: withColumns(user?.listColumns, list, picked) as Prisma.InputJsonValue } });
}
