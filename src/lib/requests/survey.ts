// Customer satisfaction surveys: a one-time link emailed when a request is resolved or closed.
import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { getSetting, type SettingValue } from "@/lib/settings";
import { SURVEY_PAGE_TEXT } from "@/lib/survey-translation";
import { NOTIFY_INCLUDE, notifyRequest } from "./notify";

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
 * Sends a survey for a request that has just been resolved or closed, once per request.
 * Runs inside the transaction that completed the request.
 */
export async function maybeSendSurvey(tx: Tx, requestId: string, prefixes: SettingValue<"requests">) {
  const survey = await getSetting("survey", tx);
  if (!survey.enabled) return;
  const existing = await tx.surveyResponse.findUnique({ where: { requestId }, select: { id: true } });
  if (existing) return;
  const request = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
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

/**
 * Loads an open survey by its link token, or why it cannot be answered: the default message
 * and its key among the survey's page texts (so the page can show it translated).
 */
export async function findSurvey(token: string) {
  const row = await db.surveyResponse.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { request: { select: { number: true, kind: true, subject: true } } },
  });
  if (!row) return { error: SURVEY_PAGE_TEXT.invalid, reason: "invalid" } as const;
  if (row.respondedAt) return { error: SURVEY_PAGE_TEXT.answered, reason: "answered" } as const;
  if (row.expiresAt < new Date()) return { error: SURVEY_PAGE_TEXT.expired, reason: "expired" } as const;
  return { survey: row } as const;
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
