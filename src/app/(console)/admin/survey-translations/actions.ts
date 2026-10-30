"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { deleteSurveyTranslation, saveSurveyTranslation, setSurveyTranslationActive } from "@/lib/survey-translation-store";

const PATH = "/admin/survey-translations";

/** Creates (no id) or saves a translation, then goes back to the list. */
export async function saveSurveyTranslationAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.portal");
  const out = await saveSurveyTranslation(id, (k) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : null;
  }, admin.id);
  if ("error" in out) return out.field ? { error: out.error, fieldErrors: { [out.field]: [out.error] } } : { error: out.error };
  revalidatePath(PATH);
  redirect(PATH);
}

export async function setSurveyTranslationActiveAction(id: string, isActive: boolean): Promise<FormState> {
  const admin = await requireAdmin("admin.portal");
  await setSurveyTranslationActive(id, isActive, admin.id);
  revalidatePath(PATH);
  return { ok: true };
}

export async function deleteSurveyTranslationAction(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.portal");
  await deleteSurveyTranslation(id, admin.id);
  revalidatePath(PATH);
  redirect(PATH);
}
