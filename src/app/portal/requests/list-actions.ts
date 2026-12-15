"use server";

// Phase 356: saving a person's own columns for the portal's request list. Their density is saved
// by the console's Table settings action, under this list's own key.
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { savePortalListColumns } from "@/lib/portal-request-list-store";

/**
 * Saves the columns ticked in the chooser, in its order, or puts the list back as it was (Reset).
 * Only the signed-in person's own choice is written, and only columns they are offered are kept: a
 * forged column (one the requester's request page does not show) is left out.
 */
export async function savePortalColumnsAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  await savePortalListColumns(user.id, formData.get("op") === "reset" ? null : formData.getAll("column").map(String));
  revalidatePath("/portal/requests");
  return { ok: true };
}
