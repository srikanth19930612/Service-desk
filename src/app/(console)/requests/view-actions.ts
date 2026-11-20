"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { customViewKey } from "@/lib/favourite-views";
import { setFavouriteView } from "@/lib/favourite-views-store";
import type { FormState } from "@/lib/form";
import { deleteView, saveView, SavedViewError, viewHref } from "@/lib/saved-views";
import { listOfQuery, listQuery } from "@/lib/requests/list-columns";
import { isSavedTimeFilter } from "@/lib/requests/time-filter";
import { saveRequestTimeFilter } from "@/lib/requests/time-filter-store";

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

/**
 * Phase 238: the Time Filter's choice, kept for the person on every view of the list. The list
 * reopens on it with the rest of its address, read back by the list's own parser, without a range
 * of its own (which would win over the choice).
 */
export async function setTimeFilterAction(formData: FormData) {
  const user = await requireUser();
  const key = formData.get("range");
  if (isSavedTimeFilter(key)) await saveRequestTimeFilter(user.id, key);
  const { p, cols } = listOfQuery(String(formData.get("query") ?? ""));
  revalidatePath("/requests");
  redirect(`/requests${listQuery({ ...p, range: "", from: "", to: "", page: 1 }, {}, cols)}`);
}

export async function deleteViewAction(id: string): Promise<FormState> {
  const user = await requireUser();
  // Phase 219: a removed view leaves the person's favourites too.
  if (await deleteView(user.id, id)) await setFavouriteView(user.id, "requests", customViewKey(id), false);
  revalidatePath("/requests");
  return { ok: true, message: "View removed." };
}
