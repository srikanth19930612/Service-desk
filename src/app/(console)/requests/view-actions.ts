"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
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
  await deleteView(user.id, id);
  revalidatePath("/requests");
  return { ok: true, message: "View removed." };
}
