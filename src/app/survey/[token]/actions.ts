"use server";

import type { FormState } from "@/lib/form";
import { findSurvey, saveSurveyAnswers } from "@/lib/requests/survey";
import { surveyTextsIn } from "@/lib/survey-translation-store";

/**
 * Saves the answers. They are stored in the default language whatever language the survey was
 * shown in (`lang`, which only picks the language of the messages sent back).
 */
export async function submitSurvey(token: string, _: FormState, formData: FormData): Promise<FormState> {
  const texts = await surveyTextsIn(String(formData.get("lang") ?? "") || null);
  return saveSurveyAnswers(await findSurvey(token), formData, texts);
}
