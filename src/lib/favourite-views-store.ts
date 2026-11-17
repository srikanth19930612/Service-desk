// Phase 218: each person's favourite views, on their own user record. Server only.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { favouritesFor, pinnedListsWith, withFavourite, withFavouriteMoved, type FavouriteList } from "@/lib/favourite-views";

/** The views this person starred on a list, in their order. */
export async function favouriteViewsFor(userId: string, list: FavouriteList): Promise<string[]> {
  return (await favouriteStateFor(userId, list)).keys;
}

/** Phase 220: the person's favourites on a list, and whether they are pinned as quick links. */
export async function favouriteStateFor(userId: string, list: FavouriteList): Promise<{ keys: string[]; pinned: boolean }> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { favouriteViews: true, pinnedFavouriteLists: true } });
  return { keys: favouritesFor(user?.favouriteViews, list), pinned: Boolean(user?.pinnedFavouriteLists.includes(list)) };
}

/** Runs a change of the person's favourites under their row lock, as the other list settings are saved. */
async function underLock(userId: string, change: (tx: Prisma.TransactionClient) => Promise<void>) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
    await change(tx);
  });
}

async function updateFavourites(userId: string, change: (saved: unknown) => unknown) {
  await underLock(userId, async (tx) => {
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

/** Phase 220: pins the person's favourites on a list as quick links, or unpins them. */
export async function setFavouritesPinned(userId: string, list: FavouriteList, on: boolean) {
  await underLock(userId, async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { pinnedFavouriteLists: true } });
    if (!user) return;
    await tx.user.update({ where: { id: userId }, data: { pinnedFavouriteLists: pinnedListsWith(user.pinnedFavouriteLists, list, on) } });
  });
}
