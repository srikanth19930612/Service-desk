// Phase 218: each person's favourite views, on their own user record. Server only.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { favouritesFor, withFavourite, withFavouriteMoved, type FavouriteList } from "@/lib/favourite-views";

/** The views this person starred on a list, in their order. */
export async function favouriteViewsFor(userId: string, list: FavouriteList): Promise<string[]> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { favouriteViews: true } });
  return favouritesFor(user?.favouriteViews, list);
}

/** Changes the person's favourites under their row lock, as the other list settings are saved. */
async function updateFavourites(userId: string, change: (saved: unknown) => unknown) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
    const user = await tx.user.findUnique({ where: { id: userId }, select: { favouriteViews: true } });
    if (!user) return;
    await tx.user.update({ where: { id: userId }, data: { favouriteViews: change(user.favouriteViews) as Prisma.InputJsonValue } });
  });
}

/** Stars a view, or takes its star off. */
export async function setFavouriteView(userId: string, list: FavouriteList, key: string, on: boolean) {
  await updateFavourites(userId, (saved) => withFavourite(saved, list, key, on));
}

/** Phase 219: moves a favourite a place up (-1) or down (1). */
export async function moveFavouriteView(userId: string, list: FavouriteList, key: string, by: -1 | 1) {
  await updateFavourites(userId, (saved) => withFavouriteMoved(saved, list, key, by));
}
