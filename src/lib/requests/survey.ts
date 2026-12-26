// Customer satisfaction surveys: a one-time link emailed when a request is resolved or closed.
import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { getSetting, type SettingValue } from "@/lib/settings";
import { SURVEY_PAGE_TEXT, type SurveyTexts } from "@/lib/survey-translation";
import { isHeldAsOld, NOTIFY_INCLUDE, notifyRequest } from "./notify";

type Tx = Prisma.TransactionClient | typeof db;

const appUrl = () => process.env.APP_URL ?? "http://localhost:3000";

/** True when this completion should get a survey (every Nth completed request of the requester). */
export function shouldSendSurvey(enabled: boolean, everyNth: number, completedCount: number) {
  return enabled && completedCount > 0 && completedCount % everyNth === 0;
}

export type SurveySchedule = "EVERY" | "NTH_ALL" | "NTH_REQUESTER";

/** The N a schedule counts by: every request is every first one. Pure. */
export const surveyEvery = (schedule: SurveySchedule, everyNth: number) => (schedule === "EVERY" ? 1 : everyNth);

/**
 * Sends a survey for a request that has just been resolved or closed, once per request. Phase 451:
 * when it is closed, unless the settings ask for it already when it is resolved (one closed at once
 * gets it either way); never for one closed because it was merged into another.
 * Runs inside the transaction that completed the request.
 */
export async function maybeSendSurvey(tx: Tx, requestId: string, prefixes: SettingValue<"requests">, at: "resolved" | "closed") {
  const survey = await getSetting("survey", tx);
  if (!survey.enabled || (at === "resolved" && survey.sendWhen === "CLOSED")) return;
  const existing = await tx.surveyResponse.findUnique({ where: { requestId }, select: { id: true } });
  if (existing) return;
  const request = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
  if (request.mergedIntoId) return;
  // Phase 442: its mail would be held back, so there is no survey to wait for.
  if (await isHeldAsOld(tx, "survey.requester", request)) return;
  // Every request needs no count; the counted schedules count the desk's completed requests or the requester's.
  const completed =
    survey.schedule === "EVERY"
      ? 1
      : await tx.request.count({
          where: { ...(survey.schedule === "NTH_REQUESTER" ? { requesterId: request.requesterId } : {}), isDeleted: false, status: { statusType: "COMPLETED", NOT: { systemKey: "canceled" } } },
        });
  if (!shouldSendSurvey(survey.enabled, surveyEvery(survey.schedule, survey.everyNth), completed)) return;

  const token = randomBytes(24).toString("base64url");
  await tx.surveyResponse.create({
    data: { requestId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + survey.validDays * 86_400_000) },
  });
  await notifyRequest(tx, "survey.requester", request, [request.requester.email], prefixes, {
    "survey.link": `${appUrl()}/survey/${token}`,
    "actor.name": "Service Desk",
  });
}

/**
 * One answer. A rating's value is its satisfaction level (1 = worst); `label` is that level's
 * name and `scale` how many levels there were when it was given (5 for older answers).
 */
export type SurveyAnswer = { questionId: string; text: string; type: string; value: string; label?: string; scale?: number };

/** A level on a scale of `scale` levels, as a score from 1 to 5. */
export function levelScore(level: number, scale: number) {
  if (!Number.isInteger(level) || scale < 2 || level < 1 || level > scale) return NaN;
  return 1 + ((level - 1) * 4) / (scale - 1);
}

const SURVEY_INCLUDE = { request: { select: { number: true, kind: true, subject: true } } } as const;

/** The one rule for every way in: a survey is open until it is answered or its time is up. */
function openOrWhy<T extends { respondedAt: Date | null; expiresAt: Date }>(row: T | null) {
  if (!row) return { error: SURVEY_PAGE_TEXT.invalid, reason: "invalid" } as const;
  if (row.respondedAt) return { error: SURVEY_PAGE_TEXT.answered, reason: "answered" } as const;
  if (row.expiresAt < new Date()) return { error: SURVEY_PAGE_TEXT.expired, reason: "expired" } as const;
  return { survey: row } as const;
}

/**
 * Loads an open survey by its link token, or why it cannot be answered: the default message
 * and its key among the survey's page texts (so the page can show it translated).
 */
export async function findSurvey(token: string) {
  const row = await db.surveyResponse.findUnique({ where: { tokenHash: hashToken(token) }, include: SURVEY_INCLUDE });
  return openOrWhy(row);
}

export type FoundSurvey = Awaited<ReturnType<typeof findSurvey>>;

/**
 * Phase 352: the surveys that are a person's own, signed in: sent for a request they are the
 * requester of. A request in the trash is left out, as the portal leaves it out everywhere.
 */
const ownSurveyWhere = (userId: string): Prisma.SurveyResponseWhereInput => ({ request: { requesterId: userId, isDeleted: false } });

/**
 * Phase 352, the portal home's "My pending surveys": the person's own surveys that can still be
 * answered (by the rule of `openOrWhy`), newest first.
 */
export function pendingSurveysFor(userId: string, take = 20) {
  return db.surveyResponse.findMany({
    where: { ...ownSurveyWhere(userId), respondedAt: null, expiresAt: { gte: new Date() } },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    take,
    select: { id: true, sentAt: true, request: SURVEY_INCLUDE.request },
  });
}

/**
 * Phase 352: a survey opened signed in, by its id instead of the emailed link's token (the token
 * is stored hashed, so no link can be made from it). Somebody else's survey reads as "invalid",
 * exactly like an id that does not exist; the person's own follows the emailed link's rules.
 */
export async function findOwnSurvey(id: string, userId: string): Promise<FoundSurvey> {
  const row = await db.surveyResponse.findFirst({ where: { id, ...ownSurveyWhere(userId) }, include: SURVEY_INCLUDE });
  return openOrWhy(row);
}

/**
 * Saves the answers of a survey found by `findSurvey` or `findOwnSurvey`. They are stored in the
 * default language whatever language the survey was shown in; `texts` only words the reply.
 */
export async function saveSurveyAnswers(found: FoundSurvey, formData: FormData, texts: SurveyTexts): Promise<FormState> {
  if (found.reason) return { error: texts[found.reason] };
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
      fieldErrors[`q_${q.id}`] = [texts.choose];
      continue;
    }
    if (q.type === "RATING") answers.push({ questionId: q.id, text: q.text, type: q.type, value, label: levels[level(value) - 1], scale: levels.length });
    else if (value) answers.push({ questionId: q.id, text: q.text, type: q.type, value });
  }
  if (Object.keys(fieldErrors).length) return { error: texts.required, fieldErrors };

  const comment = String(formData.get("comment") ?? "").trim().slice(0, 5000) || null;
  // Only the first submission counts.
  const saved = await db.surveyResponse.updateMany({
    where: { id: found.survey.id, respondedAt: null },
    data: { respondedAt: new Date(), answers, score: scoreAnswers(answers), comment },
  });
  if (saved.count === 0) return { error: texts.answered };
  return { ok: true, message: "done" };
}

/**
 * Average of the rating answers, each scaled from its satisfaction levels to 1-5 (so scores
 * stay comparable when the levels change), and yes/no answers (yes = 5, no = 1).
 */
export function scoreAnswers(answers: SurveyAnswer[]) {
  const values = answers
    .map((a) => (a.type === "RATING" ? levelScore(Number(a.value), a.scale ?? 5) : a.type === "YES_NO" ? (a.value === "yes" ? 5 : a.value === "no" ? 1 : NaN) : NaN))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
  return values.length ? Math.round((values.reduce((s, n) => s + n, 0) / values.length) * 100) / 100 : null;
}
