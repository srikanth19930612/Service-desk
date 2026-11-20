// Phase 256: the reference's survey messages on the real survey: the Failure message for someone
// who already answered, from the settings (the standard text when blank), on the page's check and
// on a second submission; the Thanks message in the survey's texts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { submitSurvey } from "@/app/survey/[token]/actions";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { findSurvey } from "@/lib/requests/survey";
import { createRequest } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";
import { surveyIn, surveyTextsIn } from "@/lib/survey-translation-store";

const MARK = "@p256.int.test";
let original: Awaited<ReturnType<typeof getSetting<"survey">>>;
let requesterId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { requesterId: { in: users.map((u) => u.id) } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  original = await getSetting("survey");
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P256 Requester" } })).id;
});

afterAll(async () => {
  await saveSetting("survey", original);
  await cleanup();
  await db.$disconnect();
});

/** A form answering every active question, so a submission goes through. */
async function answers() {
  const f = new FormData();
  for (const q of await db.surveyQuestion.findMany({ where: { isActive: true } })) f.set(`q_${q.id}`, q.type === "YES_NO" ? "yes" : q.type === "RATING" ? "1" : "");
  return f;
}

describe("survey messages", () => {
  it("show the Failure message to someone who already answered, and the Thanks message above Send", async () => {
    await saveSetting("survey", { ...original, beforeSend: "P256 Your answers help us.", failure: "P256 Already done, thank you." });
    expect((await surveyIn(null)).texts).toMatchObject({ beforeSend: "P256 Your answers help us.", answered: "P256 Already done, thank you." });

    const actor = { id: requesterId, name: "P256 Requester", type: "user" as const };
    const r = await createRequest({ kind: "INCIDENT", subject: "P256 survey", requesterId }, actor, { source: "console" });
    const token = `p256-token-${r.id}`;
    await db.surveyResponse.create({ data: { requestId: r.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 86_400_000) } });
    expect(await submitSurvey(token, undefined, await answers())).toMatchObject({ ok: true });
    // Sent again: the Failure message; the page says the same.
    expect(await submitSurvey(token, undefined, await answers())).toEqual({ error: "P256 Already done, thank you." });
    const found = await findSurvey(token);
    expect(found.reason).toBe("answered");
    expect((await surveyTextsIn(null))[found.reason!]).toBe("P256 Already done, thank you.");

    // Blank: the standard text, and no Thanks message.
    await saveSetting("survey", { ...original, beforeSend: "", failure: "" });
    expect(await submitSurvey(token, undefined, await answers())).toEqual({ error: "Thanks, we already have your answers for this request." });
    expect((await surveyIn(null)).texts.beforeSend).toBe("");
  });
});
