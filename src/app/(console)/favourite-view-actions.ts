"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { isFavouriteKey, isFavouriteList } from "@/lib/favourite-views";
import { setFavouriteView } from "@/lib/favourite-views-store";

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
