// Phase 110: survey translations. A translation is saved from the form, shown when enabled,
// sends the survey's messages back in its language, and leaves the stored answers in the
// default language.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { submitSurvey } from "@/app/survey/[token]/actions";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import type { SurveyAnswer } from "@/lib/requests/survey";
import { createRequest } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";
import { deleteSurveyTranslation, saveSurveyTranslation, setSurveyTranslationActive, surveyIn } from "@/lib/survey-translation-store";

const MARK = "@p110.int.test";
const P = "INTP110 ";
const LANG = "cy";
let savedLevels: Awaited<ReturnType<typeof getSetting<"surveyLevels">>>;
let actorId = "";
let requesterId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.surveyTranslation.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.surveyQuestion.deleteMany({ where: { text: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const getter = (values: Record<string, string>) => (k: string) => values[k] ?? null;

beforeAll(async () => {
  await cleanup();
  savedLevels = await getSetting("surveyLevels");
  await saveSetting("surveyLevels", { levels: ["Bad", "Fine", "Great"] });
  actorId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P110 Admin", userType: "TECHNICIAN" } })).id;
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P110 Requester" } })).id;
});

afterAll(async () => {
  await saveSetting("surveyLevels", savedLevels);
  await cleanup();
  await db.$disconnect();
});

describe("survey translations", () => {
  it("are saved from the form, shown when enabled, and keep the answers in the default language", async () => {
    const q = await db.surveyQuestion.create({ data: { text: `${P}How was it?`, type: "RATING", sortOrder: -1000 } });
    const others = await db.surveyQuestion.findMany({ where: { isActive: true, id: { not: q.id } }, select: { id: true, type: true } });

    // A language is needed, and only one translation per language.
    expect(await saveSurveyTranslation(null, getter({ language: "xx" }), actorId)).toMatchObject({ field: "language" });
    const texts = {
      language: LANG,
      [`q_${q.id}`]: "Sut oedd hi?",
      level_Great: "Gwych",
      msg_choose: "Dewiswch ateb.",
      msg_required: "Atebwch bob cwestiwn.",
      msg_answered: "Diolch, mae gennym eich atebion.",
    };
    const created = await saveSurveyTranslation(null, getter(texts), actorId);
    expect(created).toHaveProperty("id");
    const id = (created as { id: string }).id;
    expect(await saveSurveyTranslation(null, getter(texts), actorId)).toMatchObject({ field: "language" });

    const shown = await surveyIn(LANG);
    expect(shown.questions.find((x) => x.id === q.id)?.text).toBe("Sut oedd hi?");
    expect(shown.levels).toEqual(["Bad", "Fine", "Gwych"]);
    expect(shown.texts.choose).toBe("Dewiswch ateb.");

    // Disabled: requesters get the default texts; the preview still shows it.
    await setSurveyTranslationActive(id, false, actorId);
    expect((await surveyIn(LANG)).levels).toEqual(["Bad", "Fine", "Great"]);
    expect((await surveyIn(LANG, false)).levels).toEqual(["Bad", "Fine", "Gwych"]);
    await setSurveyTranslationActive(id, true, actorId);

    const actor = { id: actorId, name: "P110 Admin", type: "user" as const };
    const r = await createRequest({ kind: "INCIDENT", subject: "P110 survey", requesterId }, actor, { source: "console" });
    const token = "p110-token-" + r.id;
    await db.surveyResponse.create({ data: { requestId: r.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 86_400_000) } });
    const form = (value: string) => {
      const f = new FormData();
      f.set("lang", LANG);
      f.set(`q_${q.id}`, value);
      for (const o of others) f.set(`q_${o.id}`, o.type === "YES_NO" ? "yes" : o.type === "RATING" ? "1" : "");
      return f;
    };

    // The messages come back translated.
    const missing = await submitSurvey(token, undefined, form(""));
    expect(missing).toMatchObject({ error: "Atebwch bob cwestiwn.", fieldErrors: { [`q_${q.id}`]: ["Dewiswch ateb."] } });

    // The answer is stored with the default question text and level name.
    expect(await submitSurvey(token, undefined, form("3"))).toMatchObject({ ok: true });
    const res = await db.surveyResponse.findUniqueOrThrow({ where: { requestId: r.id } });
    const mine = (res.answers as SurveyAnswer[]).find((x) => x.questionId === q.id);
    expect(mine).toMatchObject({ text: `${P}How was it?`, value: "3", label: "Great", scale: 3 });

    expect(await submitSurvey(token, undefined, form("3"))).toMatchObject({ error: "Diolch, mae gennym eich atebion." });

    // Edited: a box left blank goes back to the default text.
    await saveSurveyTranslation(id, getter({ [`q_${q.id}`]: "Sut oedd y gwasanaeth?" }), actorId);
    const edited = await surveyIn(LANG);
    expect(edited.questions.find((x) => x.id === q.id)?.text).toBe("Sut oedd y gwasanaeth?");
    expect(edited.levels).toEqual(["Bad", "Fine", "Great"]);

    // A question that is off while the translation is saved keeps its text for when it is back.
    await db.surveyQuestion.update({ where: { id: q.id }, data: { isActive: false } });
    await saveSurveyTranslation(id, getter({}), actorId);
    await db.surveyQuestion.update({ where: { id: q.id }, data: { isActive: true } });
    expect((await surveyIn(LANG)).questions.find((x) => x.id === q.id)?.text).toBe("Sut oedd y gwasanaeth?");

    await deleteSurveyTranslation(id, actorId);
    expect(await db.surveyTranslation.findUnique({ where: { id } })).toBeNull();
  });
});
