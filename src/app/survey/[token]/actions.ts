"use server";

import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import type { FormState } from "@/lib/form";
import { findSurvey, scoreAnswers, type SurveyAnswer } from "@/lib/requests/survey";

export async function submitSurvey(token: string, _: FormState, formData: FormData): Promise<FormState> {
  const found = await findSurvey(token);
  if ("error" in found) return { error: found.error };
  const questions = await db.surveyQuestion.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  const { levels } = await getSetting("surveyLevels");
  const level = (v: string) => (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= levels.length ? Number(v) : 0);

  const answers: SurveyAnswer[] = [];
  const fieldErrors: Record<string, string[]> = {};
  for (const q of questions) {
    const value = String(formData.get(`q_${q.id}`) ?? "").trim().slice(0, 2000);
    const valid =
      q.type === "RATING" ? level(value) > 0 : q.type === "YES_NO" ? value === "yes" || value === "no" : true;
    if (q.type !== "TEXT" && !valid) {
      fieldErrors[`q_${q.id}`] = ["Choose an answer."];
      continue;
    }
    if (q.type === "RATING") answers.push({ questionId: q.id, text: q.text, type: q.type, value, label: levels[level(value) - 1], scale: levels.length });
    else if (value) answers.push({ questionId: q.id, text: q.text, type: q.type, value });
  }
  if (Object.keys(fieldErrors).length) return { error: "Please answer each question.", fieldErrors };

  const comment = String(formData.get("comment") ?? "").trim().slice(0, 5000) || null;
  // Only the first submission counts.
  const saved = await db.surveyResponse.updateMany({
    where: { id: found.survey.id, respondedAt: null },
    data: { respondedAt: new Date(), answers, score: scoreAnswers(answers), comment },
  });
  if (saved.count === 0) return { error: "Thanks, we already have your answers for this request." };
  return { ok: true, message: "done" };
}
