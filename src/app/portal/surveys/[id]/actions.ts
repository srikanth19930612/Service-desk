"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { findOwnSurvey, saveSurveyAnswers } from "@/lib/requests/survey";
import { surveyTextsIn } from "@/lib/survey-translation-store";

/**
 * Phase 352: saves the answers of a survey the signed-in person opened from the portal. The id
 * alone gives nothing: the survey must be the caller's own (`findOwnSurvey`), so a forged id of
 * somebody else's survey is answered like one that does not exist. The saving itself is the
 * emailed link's (`saveSurveyAnswers`).
 */
export async function submitOwnSurvey(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const texts = await surveyTextsIn(String(formData.get("lang") ?? "") || null);
  const state = await saveSurveyAnswers(await findOwnSurvey(id, user.id), formData, texts);
  // The home's My pending surveys no longer lists it.
  if (state?.ok) revalidatePath("/portal");
  return state;
}
