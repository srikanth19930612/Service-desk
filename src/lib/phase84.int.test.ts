// Phase 84: satisfaction levels for survey ratings (worst first, scores kept on 1-5), and
// additional fields on vendors.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { submitSurvey } from "@/app/survey/[token]/actions";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { applyRecordFields, recordFieldDefs } from "@/lib/record-fields";
import { levelScore, scoreAnswers, type SurveyAnswer } from "@/lib/requests/survey";
import { createRequest } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";
import { changeLevels, saveLevelChange } from "@/lib/survey-levels";

const MARK = "@p84.int.test";
const P = "INTP84 ";
let saved: Awaited<ReturnType<typeof getSetting<"surveyLevels">>>;
let actorId = "";
let requesterId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.surveyQuestion.deleteMany({ where: { text: { startsWith: P } } });
  await db.recordField.deleteMany({ where: { key: { startsWith: "intp84" } } });
  await db.vendor.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  saved = await getSetting("surveyLevels");
  actorId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P84 Admin", userType: "TECHNICIAN" } })).id;
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P84 Requester" } })).id;
});

afterAll(async () => {
  await saveSetting("surveyLevels", saved);
  await cleanup();
  await db.$disconnect();
});

describe("satisfaction levels", () => {
  it("are added, renamed, moved and deleted within 2 to 10 unique names", () => {
    const start = ["Poor", "Good", "Excellent"];
    expect(changeLevels(start, { op: "add", name: " Outstanding " })).toEqual({ levels: ["Poor", "Good", "Excellent", "Outstanding"] });
    expect(changeLevels(start, { op: "add", name: "good" })).toHaveProperty("error");
    expect(changeLevels(start, { op: "rename", index: 1, name: "Fine" })).toEqual({ levels: ["Poor", "Fine", "Excellent"] });
    expect(changeLevels(start, { op: "rename", index: 1, name: "excellent" })).toHaveProperty("error");
    expect(changeLevels(start, { op: "move", index: 0, by: 1 })).toEqual({ levels: ["Good", "Poor", "Excellent"] });
    expect(changeLevels(start, { op: "move", index: 0, by: -1 })).toHaveProperty("error");
    expect(changeLevels(start, { op: "delete", index: 2 })).toEqual({ levels: ["Poor", "Good"] });
    expect(changeLevels(["Poor", "Good"], { op: "delete", index: 0 })).toHaveProperty("error");
    expect(changeLevels(Array.from({ length: 10 }, (_, i) => `L${i}`), { op: "add", name: "More" })).toHaveProperty("error");
  });

  it("score each rating on 1 to 5 whatever the number of levels", () => {
    expect(levelScore(1, 3)).toBe(1);
    expect(levelScore(2, 3)).toBe(3);
    expect(levelScore(3, 3)).toBe(5);
    expect(levelScore(4, 3)).toBeNaN();
    const a = (value: string, scale?: number): SurveyAnswer => ({ questionId: "q", text: "t", type: "RATING", value, scale });
    // An older answer without a scale is on 1-5.
    expect(scoreAnswers([a("4")])).toBe(4);
    expect(scoreAnswers([a("2", 3), a("4")])).toBe(3.5);
  });

  it("are what the survey offers, and answers keep the level's name and scale", async () => {
    await saveSetting("surveyLevels", { levels: ["Bad", "Fine", "Great"] });
    const out = await saveLevelChange({ op: "rename", index: 2, name: "Superb" }, actorId);
    expect(out).toEqual({ levels: ["Bad", "Fine", "Superb"] });

    const q = await db.surveyQuestion.create({ data: { text: `${P}How did we do?`, type: "RATING", sortOrder: -1000 } });
    const others = await db.surveyQuestion.findMany({ where: { isActive: true, id: { not: q.id } }, select: { id: true, type: true } });
    const actor = { id: actorId, name: "P84 Admin", type: "user" as const };
    const r = await createRequest({ kind: "INCIDENT", subject: "P84 survey", requesterId }, actor, { source: "console" });
    const token = "p84-token-" + r.id;
    await db.surveyResponse.create({ data: { requestId: r.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 86_400_000) } });
    const form = (value: string) => {
      const f = new FormData();
      f.set(`q_${q.id}`, value);
      // Other active questions on this desk get a valid answer too.
      for (const o of others) f.set(`q_${o.id}`, o.type === "YES_NO" ? "yes" : o.type === "RATING" ? "1" : "");
      return f;
    };
    expect(await submitSurvey(token, undefined, form("4"))).toMatchObject({ error: expect.any(String) });
    expect(await submitSurvey(token, undefined, form("3"))).toMatchObject({ ok: true });
    const res = await db.surveyResponse.findUniqueOrThrow({ where: { requestId: r.id } });
    const mine = (res.answers as SurveyAnswer[]).find((x) => x.questionId === q.id);
    expect(mine).toMatchObject({ value: "3", label: "Superb", scale: 3 });
  });
});

describe("vendor additional fields", () => {
  it("are kept on the vendor and checked like any record's", async () => {
    await db.recordField.create({ data: { module: "VENDOR", key: "intp84_account", label: "Account number", required: true } });
    const defs = await recordFieldDefs("VENDOR");
    expect(defs.map((d) => d.key)).toContain("intp84_account");
    const missing = await applyRecordFields(db, "VENDOR", { intp84_account: "" }, {});
    expect(Object.keys(missing?.errors ?? {})).toEqual(["cf.intp84_account"]);
    const ok = await applyRecordFields(db, "VENDOR", { intp84_account: "ACC-77" }, {});
    const v = await db.vendor.create({ data: { name: `${P}Supplier`, customFields: ok!.values } });
    expect(v.customFields).toMatchObject({ intp84_account: "ACC-77" });
  });
});
