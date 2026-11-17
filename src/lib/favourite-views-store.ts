// Phase 218: each person's favourite views, on their own user record. Server only.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { favouritesFor, withFavourite, type FavouriteList } from "@/lib/favourite-views";

/** The views this person starred on a list. */
export async function favouriteViewsFor(userId: string, list: FavouriteList): Promise<string[]> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { favouriteViews: true } });
  return favouritesFor(user?.favouriteViews, list);
}

/** Stars a view, or takes its star off, under the person's row lock as the other list settings are. */
export async function setFavouriteView(userId: string, list: FavouriteList, key: string, on: boolean) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
    const user = await tx.user.findUnique({ where: { id: userId }, select: { favouriteViews: true } });
    if (!user) return;
    await tx.user.update({ where: { id: userId }, data: { favouriteViews: withFavourite(user.favouriteViews, list, key, on) as Prisma.InputJsonValue } });
  });
}
