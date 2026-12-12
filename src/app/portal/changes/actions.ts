"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { RAISE_FIELDS, raiseChange, type RaiseInput } from "@/lib/portal-changes";

/**
 * Phase 364: raises a change from the portal's short form. Only the form's six fields are read:
 * anything else posted (an owner, a template, a workflow, roles) is left where it lies. The right
 * is checked by raiseChange, so a person without it is refused here too.
 */
export async function raisePortalChange(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const input: RaiseInput = {};
  for (const k of RAISE_FIELDS) {
    const v = formData.get(k);
    if (typeof v === "string") input[k] = v;
  }
  const result = await raiseChange(user, input);
  if (!result.ok) return { error: result.error, fieldErrors: result.fieldErrors };
  revalidatePath("/portal/changes");
  redirect(`/portal/changes/${result.number}`);
}
