// Reading and saving survey translations (see survey-translation.ts for the pure parts).
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import {
  defaultSurveyTexts,
  isSurveyLanguage,
  parseTranslation,
  translateSurvey,
  translationFromForm,
  type SurveyQuestionText,
} from "@/lib/survey-translation";

/** The survey in the default language: active questions, satisfaction levels and page texts. */
export async function defaultSurvey() {
  const [questions, { levels }, settings] = await Promise.all([
    db.surveyQuestion.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    getSetting("surveyLevels"),
    getSetting("survey"),
  ]);
  return {
    questions: questions.map((q): SurveyQuestionText => ({ id: q.id, text: q.text, type: q.type })),
    levels,
    texts: defaultSurveyTexts(settings),
  };
}

export const listSurveyTranslations = () =>
  db.surveyTranslation.findMany({
    orderBy: { language: "asc" },
    include: { createdBy: { select: { name: true } }, updatedBy: { select: { name: true } } },
  });

export const activeSurveyLanguages = async () =>
  (await db.surveyTranslation.findMany({ where: { isActive: true }, select: { language: true }, orderBy: { language: "asc" } })).map((t) => t.language);

/**
 * The survey as shown in `language` (null: the default texts). `activeOnly` leaves a disabled
 * translation out, as on the public page; the preview shows any.
 */
export async function surveyIn(language: string | null, activeOnly = true) {
  const survey = await defaultSurvey();
  if (!language) return survey;
  const row = await db.surveyTranslation.findUnique({ where: { language } });
  if (!row || (activeOnly && !row.isActive)) return survey;
  return translateSurvey(survey, parseTranslation(row));
}

/** The page texts in `language` (for messages shown without the questions). */
export async function surveyTextsIn(language: string | null) {
  return (await surveyIn(language)).texts;
}

/**
 * Creates (no id) or updates a translation from the translation form, which has a box for each
 * active question and each level. An update keeps the texts of questions and levels not on the
 * form (an inactive question, a level renamed away), in case they come back.
 */
export async function saveSurveyTranslation(id: string | null, get: (name: string) => string | null, actorId: string) {
  const survey = await defaultSurvey();
  const texts = translationFromForm(get, survey.questions.map((q) => q.id), survey.levels);
  if (!id) {
    const language = (get("language") ?? "").trim();
    if (!isSurveyLanguage(language)) return { error: "Choose a language.", field: "language" } as const;
    if (await db.surveyTranslation.findUnique({ where: { language }, select: { id: true } }))
      return { error: "That language has a translation already.", field: "language" } as const;
    const row = await db.surveyTranslation.create({ data: { language, ...texts, createdById: actorId, updatedById: actorId } });
    await audit({ actorId, action: "create", entityType: "SurveyTranslation", entityId: row.id, changes: { language } });
    return { id: row.id } as const;
  }
  const row = await db.surveyTranslation.findUnique({ where: { id } });
  if (!row) return { error: "That translation no longer exists." } as const;
  const before = parseTranslation(row);
  const onForm = (ids: string[]) => (k: string) => !ids.includes(k);
  const kept = <T,>(all: Record<string, T>, off: (k: string) => boolean) => Object.fromEntries(Object.entries(all).filter(([k]) => off(k)));
  await db.surveyTranslation.update({
    where: { id },
    data: {
      questions: { ...kept(before.questions, onForm(survey.questions.map((q) => q.id))), ...texts.questions },
      levels: { ...kept(before.levels, onForm(survey.levels)), ...texts.levels },
      messages: texts.messages,
      updatedById: actorId,
    },
  });
  await audit({ actorId, action: "update", entityType: "SurveyTranslation", entityId: id, changes: { language: row.language } });
  return { id } as const;
}

export async function setSurveyTranslationActive(id: string, isActive: boolean, actorId: string) {
  const out = await db.surveyTranslation.updateMany({ where: { id }, data: { isActive, updatedById: actorId } });
  if (out.count) await audit({ actorId, action: "update", entityType: "SurveyTranslation", entityId: id, changes: { isActive } });
}

export async function deleteSurveyTranslation(id: string, actorId: string) {
  const out = await db.surveyTranslation.deleteMany({ where: { id } });
  if (out.count) await audit({ actorId, action: "delete", entityType: "SurveyTranslation", entityId: id });
}
