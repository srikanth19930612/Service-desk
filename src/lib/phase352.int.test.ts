// Phase 352: "My pending surveys" on the portal home. The widget lists the requester's own surveys
// that can still be answered, newest first; a survey is opened signed in by its id, for its own
// requester only, and saved by the emailed link's own saving.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { submitOwnSurvey } from "@/app/portal/surveys/[id]/actions";
import { submitSurvey } from "@/app/survey/[token]/actions";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { cleanWidgets, PORTAL_WIDGETS, shownWidgets, STANDARD_LAYOUT, STANDARD_WIDGETS, widgetsFromPositions } from "@/lib/portal-pages";
import { createRequest } from "@/lib/requests/service";
import { findOwnSurvey, findSurvey, pendingSurveysFor, saveSurveyAnswers } from "@/lib/requests/survey";
import { surveyTextsIn } from "@/lib/survey-translation-store";

// The action reads the signed-in person from the session cookie; here the test says who that is.
const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: session.userId }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const MARK = "@p352.int.test";
const P = "INTP352 ";
const DAY = 86_400_000;
let ana = "";
let ben = "";
/** Survey ids by name. */
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { requesterId: { in: users.map((u) => u.id) } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

/** A request of `requesterId` with a survey sent `sentDaysAgo` days ago. */
async function survey(key: string, requesterId: string, sentDaysAgo: number, more: { expired?: boolean; answered?: boolean; trashed?: boolean } = {}) {
  const actor = { id: requesterId, name: "P352", type: "user" as const };
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}${key}`, requesterId }, actor, { source: "console" });
  if (more.trashed) await db.request.update({ where: { id: r.id }, data: { isDeleted: true } });
  const row = await db.surveyResponse.create({
    data: {
      requestId: r.id,
      tokenHash: hashToken(`p352-${key}-${r.id}`),
      sentAt: new Date(Date.now() - sentDaysAgo * DAY),
      expiresAt: new Date(Date.now() + (more.expired ? -DAY : 7 * DAY)),
      respondedAt: more.answered ? new Date() : null,
    },
  });
  ids[key] = row.id;
  return `p352-${key}-${r.id}`;
}

let laptopToken = "";

beforeAll(async () => {
  await cleanup();
  ana = (await db.user.create({ data: { email: `ana${MARK}`, name: "P352 Ana", userType: "REQUESTER" } })).id;
  ben = (await db.user.create({ data: { email: `ben${MARK}`, name: "P352 Ben", userType: "REQUESTER" } })).id;
  laptopToken = await survey("laptop", ana, 3);
  await survey("printer", ana, 1);
  await survey("monitor", ana, 2);
  await survey("old", ana, 20, { expired: true });
  await survey("done", ana, 1, { answered: true });
  await survey("binned", ana, 1, { trashed: true });
  await survey("badge", ben, 1);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** A form answering every active question, so a submission goes through. */
async function answers() {
  const f = new FormData();
  for (const q of await db.surveyQuestion.findMany({ where: { isActive: true } })) f.set(`q_${q.id}`, q.type === "YES_NO" ? "yes" : q.type === "RATING" ? "1" : "");
  return f;
}

const listed = async (userId: string, take?: number) => (await pendingSurveysFor(userId, take)).map((s) => s.request.subject.slice(P.length));
const respondedAt = async (key: string) => (await db.surveyResponse.findUniqueOrThrow({ where: { id: ids[key] } })).respondedAt;

describe("the widget's list", () => {
  it("holds the requester's own surveys that can still be answered, newest first", async () => {
    // Not the expired one, the answered one, the one of a request in the trash, or Ben's.
    expect(await listed(ana)).toEqual(["printer", "monitor", "laptop"]);
    expect(await listed(ben)).toEqual(["badge"]);
    expect(await listed(ana, 2)).toEqual(["printer", "monitor"]);
    const [row] = await pendingSurveysFor(ana, 1);
    expect(row).toMatchObject({ id: ids.printer, request: { kind: "INCIDENT", subject: `${P}printer` } });
    expect(row.sentAt.getTime()).toBeLessThan(Date.now() - DAY + 60_000);
  });
});

describe("a survey opened signed in", () => {
  it("is found for its own requester only, by the emailed link's rules", async () => {
    const own = await findOwnSurvey(ids.printer, ana);
    expect(own.reason).toBeUndefined();
    expect(own.survey).toMatchObject({ id: ids.printer, request: { subject: `${P}printer` } });
    // Somebody else's survey reads exactly like an id that does not exist.
    expect(await findOwnSurvey(ids.badge, ana)).toEqual(await findOwnSurvey("no-such-survey", ana));
    expect((await findOwnSurvey(ids.badge, ana)).reason).toBe("invalid");
    expect((await findOwnSurvey(ids.printer, ben)).reason).toBe("invalid");
    expect((await findOwnSurvey(ids.binned, ana)).reason).toBe("invalid");
    expect((await findOwnSurvey(ids.old, ana)).reason).toBe("expired");
    expect((await findOwnSurvey(ids.done, ana)).reason).toBe("answered");
  });

  it("refuses a forged id: somebody else's survey stays unanswered", async () => {
    const texts = await surveyTextsIn(null);
    session.userId = ana;
    expect(await submitOwnSurvey(ids.badge, undefined, await answers())).toEqual({ error: texts.invalid });
    expect(await respondedAt("badge")).toBeNull();
    // An expired survey of her own is refused too, with the expired text.
    expect(await submitOwnSurvey(ids.old, undefined, await answers())).toEqual({ error: texts.expired });
    expect(await respondedAt("old")).toBeNull();
    expect(await listed(ben)).toEqual(["badge"]);
  });

  it("saves the requester's own answers once, and the survey leaves the list", async () => {
    const texts = await surveyTextsIn(null);
    session.userId = ana;
    // Unanswered questions are asked for, as on the emailed link's page (when the survey has any to answer).
    const needsAnswer = (await db.surveyQuestion.count({ where: { isActive: true, type: { not: "TEXT" } } })) > 0;
    if (needsAnswer) {
      expect(await submitOwnSurvey(ids.printer, undefined, new FormData())).toMatchObject({ error: texts.required });
      expect(await respondedAt("printer")).toBeNull();
    }
    const form = await answers();
    form.set("comment", "P352 quick fix, thank you");
    expect(await submitOwnSurvey(ids.printer, undefined, form)).toMatchObject({ ok: true });
    const saved = await db.surveyResponse.findUniqueOrThrow({ where: { id: ids.printer } });
    expect(saved.respondedAt).not.toBeNull();
    expect(saved.comment).toBe("P352 quick fix, thank you");
    expect(await listed(ana)).toEqual(["monitor", "laptop"]);
    // Sent again: the Failure message, and the page's check says the same.
    expect(await submitOwnSurvey(ids.printer, undefined, await answers())).toEqual({ error: texts.answered });
    expect((await findOwnSurvey(ids.printer, ana)).reason).toBe("answered");
  });

  it("shares the emailed link's saving: answered by the link, it leaves the list as well", async () => {
    expect((await findSurvey(laptopToken)).survey?.id).toBe(ids.laptop);
    expect(await submitSurvey(laptopToken, undefined, await answers())).toMatchObject({ ok: true });
    expect(await listed(ana)).toEqual(["monitor"]);
    // And the other way round: what the link finds can be saved by the shared saving only once.
    const texts = await surveyTextsIn(null);
    expect(await saveSurveyAnswers(await findOwnSurvey(ids.laptop, ana), await answers(), texts)).toEqual({ error: texts.answered });
  });
});

describe("the widget among the home's widgets", () => {
  it("is on the standard home, last, and a page may list it or leave it out", () => {
    expect(PORTAL_WIDGETS.surveys).toBe("My pending surveys");
    // Phase 353 added the consumables widget after it.
    expect(STANDARD_WIDGETS.slice(0, 5)).toEqual(["summary", "announcements", "popular", "assets", "surveys"]);
    expect(cleanWidgets(["surveys", "summary", "surveys"])).toEqual(["surveys", "summary"]);
    expect(widgetsFromPositions({ pos_summary: "2", pos_surveys: "1" })).toEqual(["surveys", "summary"]);
    expect(widgetsFromPositions({ pos_summary: "1", pos_surveys: "" })).toEqual(["summary"]);
  });

  it("shows only while the satisfaction survey is switched on, and only on a page that lists it", () => {
    const on = { summary: true, announcements: true, popular: true, assets: true, surveys: true, consumables: true, frequent: true };
    expect(shownWidgets(STANDARD_LAYOUT, on)).toContain("surveys");
    expect(shownWidgets(STANDARD_LAYOUT, { ...on, surveys: false })).toEqual(["summary", "announcements", "popular", "assets", "consumables", "frequent"]);
    // A page stored before the widget existed does not list it, so it stays off that page.
    expect(shownWidgets({ ...STANDARD_LAYOUT, widgets: cleanWidgets(["summary", "assets"]) }, on)).toEqual(["summary", "assets"]);
  });
});
