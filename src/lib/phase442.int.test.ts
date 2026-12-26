// Phase 442: customers get no automatic mail about requests raised before a day an administrator sets,
// so the old ones can be assigned, worked on and closed quietly. What a person writes to them still goes,
// and the desk's own people hear as before.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DateTime } from "luxon";
import { saveCustomerMailStart, saveJunkFilter, saveMailLook } from "@/app/(console)/admin/notifications/actions";
import { db } from "@/lib/db";
import { storeInbound } from "@/lib/mail/inbound";
import { processInboundEmails } from "@/lib/requests/inbound";
import { formatRef } from "@/lib/requests/ref";
import { addComment, createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting, type SettingKey, type SettingValue } from "@/lib/settings";
import { appTimeZone } from "@/lib/time";

const who = vi.hoisted(() => ({ id: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth/session", () => ({ requireAdmin: async () => ({ id: who.id }) }));

const MARK = "@p442.int.test";
const P = "INTP442 ";
const RULES = [
  "request.created.requester",
  "request.assigned.requester",
  "request.in_progress.requester",
  "request.reopened.requester",
  "request.followup.requester",
  "request.resolved.requester",
  "request.closed.requester",
  "request.closed.cc",
  "request.reply.requester",
  "request.assigned.technician",
  "survey.requester",
];
const today = () => DateTime.now().setZone(appTimeZone());
const day = (offset: number) => today().plus({ days: offset }).toISODate()!;

const kept: Partial<Record<SettingKey, unknown>> = {};
let rules: { event: string; enabled: boolean }[] = [];
let asha: Actor;
let tech: Actor;
let other: Actor;

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { contains: P } }] }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { fromAddress: { endsWith: MARK } }] } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  for (const k of ["customerMail", "notifications", "mailLook", "survey", "requests"] as const) kept[k] = await getSetting(k);
  rules = await db.notificationTemplate.findMany({ where: { event: { in: RULES } }, select: { event: true, enabled: true } });
  await cleanup();
  const mk = async (key: string, userType: "REQUESTER" | "TECHNICIAN"): Promise<Actor> => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P442 ${key}`, userType } });
    return { id: u.id, name: u.name, type: "user" };
  };
  asha = await mk("asha", "REQUESTER");
  tech = await mk("tech", "TECHNICIAN");
  other = await mk("other", "TECHNICIAN");
  who.id = tech.id!;
  const { NOTIFICATION_EVENTS } = await import("@/lib/requests/notification-events");
  for (const event of RULES) {
    const def = NOTIFICATION_EVENTS.find((e) => e.event === event)!;
    await db.notificationTemplate.upsert({ where: { event }, update: { enabled: true }, create: { event, subject: def.subject, body: def.body, enabled: true } });
  }
  await saveSetting("survey", { ...(kept.survey as SettingValue<"survey">), enabled: true, schedule: "EVERY" });
  await saveSetting("requests", { ...(kept.requests as SettingValue<"requests">), reopenMode: "WITHIN_DAYS", reopenWithinHours: 24, reopenFromStatusIds: [], createFromEmail: true });
});

afterEach(() => saveSetting("customerMail", { raisedFrom: null }));

afterAll(async () => {
  for (const [k, v] of Object.entries(kept)) await saveSetting(k as SettingKey, v as never);
  for (const event of RULES) {
    const was = rules.find((r) => r.event === event);
    if (was) await db.notificationTemplate.update({ where: { event }, data: { enabled: was.enabled } });
    else await db.notificationTemplate.deleteMany({ where: { event } });
  }
  await cleanup();
  await db.$disconnect();
});

const start = (raisedFrom: string) => {
  const form = new FormData();
  form.set("raisedFrom", raisedFrom);
  return saveCustomerMailStart({}, form);
};
const statusId = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;
const move = async (id: string, key: string, over: object = {}) => updateRequest(id, { statusId: await statusId(key), ...over }, other, { freeMove: true, acknowledged: true });
const rulesTo = async (key: string, id: string) =>
  (await db.emailMessage.findMany({ where: { entityId: id, direction: "OUTBOUND", toAddresses: { has: `${key}${MARK}` } }, orderBy: { createdAt: "asc" } })).map((m) => m.notificationEvent);

/** A request raised `daysAgo` days ago, with no mail about it yet. */
async function raisedAgo(subject: string, daysAgo: number) {
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: asha.id!, description: "x", emailsToNotify: [`copied${MARK}`] }, other);
  await db.request.update({ where: { id: r.id }, data: { createdAt: today().minus({ days: daysAgo }).toJSDate() } });
  await db.emailMessage.deleteMany({ where: { entityId: r.id } });
  return r;
}

describe("the day the mails to customers start from", () => {
  it("lets an old request be assigned, started and closed without a word to the customer", async () => {
    expect(await start(day(0))).toMatchObject({ ok: true });
    const old = await raisedAgo("old", 20);
    await updateRequest(old.id, { technicianId: tech.id! }, other, { acknowledged: true });
    await move(old.id, "in_progress");
    await move(old.id, "closed", { resolution: "Done long ago." });
    expect(await rulesTo("asha", old.id)).toEqual([]);
    expect(await rulesTo("copied", old.id)).toEqual([]);
    expect(await db.surveyResponse.count({ where: { requestId: old.id } })).toBe(0);
    // The technician it was given to hears as before.
    expect(await rulesTo("tech", old.id)).toEqual(["request.assigned.technician"]);
  });

  it("still sends what a technician writes to the customer of an old request", async () => {
    await start(day(0));
    const old = await raisedAgo("written", 20);
    await addComment(old.id, { kind: "REPLY", body: "Please call us.", isPublic: true }, other);
    expect(await rulesTo("asha", old.id)).toEqual(["request.reply.requester"]);
  });

  it("changes nothing for a request raised on the day or later, or without a day", async () => {
    await start(day(-1));
    const all = ["request.assigned.requester", "request.in_progress.requester", "request.closed.requester", "survey.requester"];
    const walk = async (id: string) => {
      await updateRequest(id, { technicianId: tech.id! }, other, { acknowledged: true });
      await move(id, "in_progress");
      await move(id, "closed", { resolution: "Done." });
    };
    const onTheDay = await raisedAgo("on the day", 1);
    await walk(onTheDay.id);
    expect((await rulesTo("asha", onTheDay.id)).sort()).toEqual([...all].sort());
    expect(await rulesTo("copied", onTheDay.id)).toEqual(["request.closed.cc"]);

    await start("");
    const old = await raisedAgo("no day", 20);
    await walk(old.id);
    expect((await rulesTo("asha", old.id)).sort()).toEqual([...all].sort());
  });

  it("answers a customer whose late reply to an old request starts a new one", async () => {
    const old = await raisedAgo("late", 20);
    await move(old.id, "closed", { resolution: "Done." });
    const longAgo = today().minus({ days: 10 }).toJSDate();
    await db.request.update({ where: { id: old.id }, data: { closedAt: longAgo, resolvedAt: longAgo } });
    await start(day(0));
    const ref = formatRef(old, await getSetting("requests"));
    const mime = [`From: asha${MARK}`, "To: desk@p442desk.example", `Subject: Re: [${ref}] ${P}late`, `Message-ID: <p442-${Date.now()}@mail.example>`, `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "", "It is broken again.", ""].join("\r\n");
    await storeInbound(Buffer.from(mime), `p442-${Date.now()}`);
    await processInboundEmails();
    const made = await db.request.findFirstOrThrow({ where: { followUpOfId: old.id } });
    expect(await rulesTo("asha", made.id)).toEqual(["request.followup.requester"]);
  });

  it("refuses a day still to come and what is no day, and keeps the one it had", async () => {
    await start(day(-3));
    expect(await start(day(1))).toMatchObject({ fieldErrors: { raisedFrom: [expect.stringContaining("Choose today or an earlier day.")] } });
    for (const bad of ["2026-02-30", "26/12/2026", "x"]) expect(await start(bad)).toMatchObject({ fieldErrors: { raisedFrom: ["Enter a date."] } });
    expect(await getSetting("customerMail")).toEqual({ raisedFrom: day(-3) });
    expect(await db.auditLog.count({ where: { actorId: who.id, entityType: "Setting.customerMail" } })).toBeGreaterThan(0);
  });

  it("stays when the junk filter or the colours are saved", async () => {
    await start(day(-3));
    const junk = new FormData();
    junk.set("junkCriteria", JSON.stringify({ match: "all", conditions: [] }));
    expect(await saveJunkFilter({}, junk)).toMatchObject({ ok: true });
    expect(await saveMailLook({}, new FormData())).toMatchObject({ ok: true });
    expect(await getSetting("customerMail")).toEqual({ raisedFrom: day(-3) });
  });
});
