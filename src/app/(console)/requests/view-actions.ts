"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { customViewKey } from "@/lib/favourite-views";
import { setFavouriteView } from "@/lib/favourite-views-store";
import type { FormState } from "@/lib/form";
import { deleteView, saveView, SavedViewError, viewHref } from "@/lib/saved-views";

export async function saveViewAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  let href: string;
  try {
    href = viewHref(await saveView(user.id, String(formData.get("name") ?? ""), String(formData.get("query") ?? "")));
  } catch (err) {
    if (err instanceof SavedViewError) return { error: err.message, fieldErrors: { name: [err.message] } };
    throw err;
  }
  revalidatePath("/requests");
  redirect(href);
}

export async function deleteViewAction(id: string): Promise<FormState> {
  const user = await requireUser();
  // Phase 219: a removed view leaves the person's favourites too.
  if (await deleteView(user.id, id)) await setFavouriteView(user.id, "requests", customViewKey(id), false);
  revalidatePath("/requests");
  return { ok: true, message: "View removed." };
}
