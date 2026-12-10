"use server";

// Phase 340: saving and deleting a requester's own custom views of their requests.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { CustomViewError } from "@/lib/custom-views";
import type { FormState } from "@/lib/form";
import { portalListKeepOf } from "@/lib/portal-request-list";
import { deletePortalView, portalViewFields, savePortalView } from "@/lib/portal-views";
import { parseCriteria } from "@/lib/record-criteria";

/** Saves the builder's view (a new one, or the person's own `id`) and opens it. */
export async function savePortalViewAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const { catalogue } = await portalViewFields(user.id);
  const { criteria, dropped } = parseCriteria(String(formData.get("criteria") ?? ""), catalogue, {});
  if (dropped) return { error: "A condition is not complete. Check each column, operator and value." };
  let viewId: string;
  try {
    viewId = (await savePortalView({ userId: user.id, id, name: String(formData.get("name") ?? ""), criteria })).id;
  } catch (err) {
    if (err instanceof CustomViewError) return { error: err.message, ...(err.field ? { fieldErrors: { [err.field]: [err.message] } } : {}) };
    throw err;
  }
  revalidatePath("/portal/requests");
  // Phase 356: the list's sort and rows per page stay as they were when the view was saved.
  redirect(`/portal/requests?${new URLSearchParams({ saved: viewId, ...portalListKeepOf(formData.get("keep")) })}`);
}

/** Deletes one of the person's own views and goes back to their open requests. */
export async function deletePortalViewAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await deletePortalView(user.id, id))) return { error: "That view is gone, or it is not yours." };
  revalidatePath("/portal/requests");
  redirect("/portal/requests");
}
