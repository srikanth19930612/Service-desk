"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { isFavouriteKey, isFavouriteList } from "@/lib/favourite-views";
import { moveFavouriteView, setFavouritesPinned, setFavouriteView } from "@/lib/favourite-views-store";

/**
 * Phase 218: stars a view of a list as a favourite (`on`), or takes the star off. The list's page
 * shows only the views the person may see, so a key that is not one of them is simply not shown.
 */
export async function setFavouriteViewAction(list: string, key: string, on: boolean): Promise<void> {
  const user = await requireUser();
  if (!isFavouriteList(list) || !isFavouriteKey(key)) return;
  await setFavouriteView(user.id, list, key, on);
  revalidatePath(`/${list}`);
}

/** Phase 220: pins the person's favourites on a list as quick links beside its title, or unpins them. */
export async function setFavouritesPinnedAction(list: string, on: boolean): Promise<void> {
  const user = await requireUser();
  if (!isFavouriteList(list)) return;
  await setFavouritesPinned(user.id, list, on === true);
  revalidatePath(`/${list}`);
}

/** Phase 219: moves one of the person's favourites a place up (-1) or down (1). */
export async function moveFavouriteViewAction(list: string, key: string, by: number): Promise<void> {
  const user = await requireUser();
  if (!isFavouriteList(list) || !isFavouriteKey(key) || (by !== -1 && by !== 1)) return;
  await moveFavouriteView(user.id, list, key, by);
  revalidatePath(`/${list}`);
}
