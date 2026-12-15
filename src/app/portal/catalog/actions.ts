"use server";

// Phase 362: saving a person's own layout of the service catalog.
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { saveCatalogView } from "@/lib/portal-catalog-view-store";

/**
 * Saves the layout picked on the catalog's view control. Only the signed-in person's own choice is
 * written (the form names no person), and only one of the three layouts: any other value, a
 * repeated field or a file is refused and nothing is saved.
 */
export async function saveCatalogViewAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const picked = formData.getAll("view");
  if (picked.length !== 1 || !(await saveCatalogView(user.id, picked[0]))) return { error: "Choose Panel, Card or List." };
  revalidatePath("/portal/catalog");
  return { ok: true };
}
