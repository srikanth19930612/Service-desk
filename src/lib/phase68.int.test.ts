// Phase 68: the reference's Request settings for replies, reopening, first response, notes and
// the worklog timer.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { businessMinutesBetween } from "@/lib/requests/business-hours";
import { loadCalendar } from "@/lib/requests/calendar";
import { processInboundEmails } from "@/lib/requests/inbound";
import { formatRef } from "@/lib/requests/ref";
import { replyOutcome, type ReplySettings } from "@/lib/requests/reopen";
import { autoStartTimer, toggleTimer } from "@/lib/requests/service-extras";
import { addComment, createRequest, SYSTEM_ACTOR, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p68.int.test";
const P = "INTP68 ";
const DAY = 86_400_000;
const EVENTS = ["request.requester_message.technician", "request.reopened_by_requester.technician", "request.note.technician"];
let original: Awaited<ReturnType<typeof getSetting<"requests">>>;
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
let requester: Actor;
let tech: Actor;
let other: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { contains: P } }] }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { fromAddress: { endsWith: MARK } }, { subject: { startsWith: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const set = (over: Partial<typeof original>) => saveSetting("requests", { ...original, ...over });
const statusOf = async (id: string) => (await db.request.findUniqueOrThrow({ where: { id }, include: { status: true } })).status.systemKey;
const statusId = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;
const newRequest = (subject: string) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: requester.id!, technicianId: tech.id!, description: "x" }, tech);
/** Completes the request `daysAgo` days ago in the given completed status. */
async function completed(subject: string, key: "resolved" | "closed" | "canceled", daysAgo = 1) {
  const r = await newRequest(subject);
  const at = new Date(Date.now() - daysAgo * DAY);
  await db.request.update({ where: { id: r.id }, data: { statusId: await statusId(key), resolvedAt: at, closedAt: key === "resolved" ? null : at } });
  return r;
}
async function email(r: { kind: "INCIDENT" | "SERVICE_REQUEST"; number: number; subject: string }, from: string, body: string) {
  const ref = formatRef(r, await getSetting("requests"));
  await db.emailMessage.create({
    data: { direction: "INBOUND", status: "RECEIVED", messageId: `<p68-${Math.random()}@client.example>`, fromAddress: from, toAddresses: ["servicedesk@example.com"], subject: `Re: [${ref}] ${r.subject}`, textBody: body, headers: {} },
  });
  await processInboundEmails();
}
/** Mails of `event` to `who` about the request whose subject is `about`. */
const mailsTo = (who: Actor, event: string, about: string) =>
  db.emailMessage.count({ where: { direction: "OUTBOUND", toAddresses: { has: `${who.name.split(" ")[1].toLowerCase()}${MARK}` }, subject: { startsWith: `${P}${event} ${P}${about}` } } });

beforeAll(async () => {
  original = await getSetting("requests");
  saved = await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } });
  await cleanup();
  const mk = async (key: string, userType: "REQUESTER" | "TECHNICIAN") => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P68 ${key}`, userType } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  requester = await mk("requester", "REQUESTER");
  tech = await mk("tech", "TECHNICIAN");
  other = await mk("other", "TECHNICIAN");
  for (const event of EVENTS) {
    const data = { enabled: true, subject: `${P}${event} {{request.subject}}`, body: "{{comment.body}}" };
    await db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
  }
});

afterAll(async () => {
  await saveSetting("requests", original);
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

describe("what a reply does (the rule)", () => {
  const now = new Date("2026-10-20T12:00:00Z");
  const done = (key: string, daysAgo: number) => ({ statusId: `${key}-id`, status: { statusType: "COMPLETED", systemKey: key, stopTimer: true }, closedAt: null, resolvedAt: new Date(now.getTime() - daysAgo * DAY), updatedAt: now, editorWaitingSince: null });
  const base: ReplySettings = { reopenFromStatusIds: [], reopenWithinHours: 72, reopenStatus: "open", reopenMode: "WITHIN_DAYS", reopenOtherMode: "CONVERSATION", reopenOtherStatus: "in_progress" };
  const requesterBy = { by: "REQUESTER" as const, byEmail: true };
  const techBy = { by: "TECHNICIAN" as const, byEmail: true };

  it("follows the four modes for the listed statuses", () => {
    expect(replyOutcome(done("resolved", 10), { ...base, reopenMode: "ALWAYS" }, requesterBy, now)).toEqual({ action: "MOVE", statusKey: "open", reopen: true });
    expect(replyOutcome(done("resolved", 2), base, requesterBy, now)).toMatchObject({ action: "MOVE" });
    expect(replyOutcome(done("closed", 2), base, requesterBy, now)).toMatchObject({ action: "MOVE" });
    expect(replyOutcome(done("closed", 5), base, requesterBy, now)).toEqual({ action: "NEW_REQUEST" });
    expect(replyOutcome(done("resolved", 1), { ...base, reopenMode: "CONVERSATION" }, requesterBy, now)).toEqual({ action: "KEEP", notify: true });
    expect(replyOutcome(done("resolved", 1), { ...base, reopenMode: "NEW_REQUEST" }, requesterBy, now)).toEqual({ action: "NEW_REQUEST" });
  });

  it("treats the remaining completed statuses on their own", () => {
    expect(replyOutcome(done("canceled", 1), base, requesterBy, now)).toEqual({ action: "KEEP", notify: false });
    expect(replyOutcome(done("canceled", 1), { ...base, reopenOtherMode: "REOPEN" }, requesterBy, now)).toEqual({ action: "MOVE", statusKey: "in_progress", reopen: true });
    expect(replyOutcome(done("closed", 1), { ...base, reopenFromStatusIds: ["resolved-id"] }, requesterBy, now)).toEqual({ action: "KEEP", notify: false });
  });

  it("lets technicians' email replies reopen only when allowed, and never raise a new request", () => {
    expect(replyOutcome(done("resolved", 1), base, techBy, now)).toEqual({ action: "KEEP", notify: true });
    expect(replyOutcome(done("resolved", 1), { ...base, technicianEmailReopen: true }, { by: "TECHNICIAN", byEmail: false }, now)).toEqual({ action: "KEEP", notify: true });
    expect(replyOutcome(done("resolved", 1), { ...base, technicianEmailReopen: true }, techBy, now)).toMatchObject({ action: "MOVE", reopen: true });
    expect(replyOutcome(done("closed", 9), { ...base, technicianEmailReopen: true }, techBy, now)).toEqual({ action: "KEEP", notify: true });
  });

  it("moves on-hold requests from the picked statuses, and for technicians only when allowed", () => {
    const held = (id: string) => ({ statusId: id, status: { statusType: "IN_PROGRESS", systemKey: "on_hold", stopTimer: true }, closedAt: null, resolvedAt: null, updatedAt: now, editorWaitingSince: null as Date | null });
    const onHold = { ...base, onHoldReplyStatus: "open" };
    expect(replyOutcome(held("a"), onHold, requesterBy, now)).toEqual({ action: "MOVE", statusKey: "open", reopen: false });
    expect(replyOutcome(held("a"), { ...onHold, onHoldReplyStatusIds: ["b"] }, requesterBy, now)).toEqual({ action: "KEEP", notify: true });
    expect(replyOutcome(held("a"), onHold, techBy, now)).toEqual({ action: "KEEP", notify: true });
    expect(replyOutcome(held("a"), { ...onHold, onHoldTechnicianReply: true }, techBy, now)).toMatchObject({ action: "MOVE" });
    expect(replyOutcome({ ...held("a"), editorWaitingSince: now }, onHold, requesterBy, now)).toEqual({ action: "KEEP", notify: true });
  });
});

describe("replies by email", () => {
  it("keep a late reply on the request when email may not raise one (it is never lost)", async () => {
    await set({ reopenMode: "WITHIN_DAYS", reopenWithinHours: 48, reopenFromStatusIds: [], createFromEmail: false });
    const r = await completed("late reply", "closed", 5);
    await email(r, `requester${MARK}`, "Late but still broken.");
    expect(await db.requestComment.count({ where: { requestId: r.id, body: { contains: "Late but still broken" } } })).toBe(1);
    expect(await statusOf(r.id)).toBe("closed");
  });

  it("raise a new request for a late reply when email may", async () => {
    await set({ reopenMode: "WITHIN_DAYS", reopenWithinHours: 48, reopenFromStatusIds: [], createFromEmail: true });
    const r = await completed("late new", "closed", 5);
    await email(r, `requester${MARK}`, "Broken again much later.");
    expect(await db.requestComment.count({ where: { requestId: r.id } })).toBe(0);
    expect(await db.request.count({ where: { requesterId: requester.id!, NOT: { id: r.id }, subject: { contains: `${P}late new` } } })).toBe(1);
  });

  it("reopen on a technician's email only when allowed, and keep it on the request otherwise", async () => {
    await set({ reopenMode: "WITHIN_DAYS", reopenWithinHours: 240, reopenFromStatusIds: [], createFromEmail: true, technicianEmailReopen: false });
    const r = await completed("tech email", "resolved", 1);
    await email(r, `tech${MARK}`, "Checking in by email.");
    expect(await statusOf(r.id)).toBe("resolved");
    await set({ reopenMode: "WITHIN_DAYS", reopenWithinHours: 240, reopenFromStatusIds: [], createFromEmail: true, technicianEmailReopen: true });
    await email(r, `tech${MARK}`, "Reopening this by email.");
    expect(await statusOf(r.id)).toBe("open");
    // Past the window a technician's mail stays a note: no request is raised in their name.
    const old = await completed("tech email old", "closed", 30);
    await email(old, `tech${MARK}`, "Late technician note.");
    expect(await db.requestComment.count({ where: { requestId: old.id, body: { contains: "Late technician note" } } })).toBe(1);
    expect(await db.request.count({ where: { requesterId: tech.id! } })).toBe(0);
  });

  it("keep a reply as conversation, telling the technician, or quietly for the remaining statuses", async () => {
    await set({ reopenMode: "CONVERSATION", reopenFromStatusIds: [], reopenOtherMode: "CONVERSATION", createFromEmail: true });
    const r = await completed("conversation", "resolved", 1);
    await email(r, `requester${MARK}`, "Thanks, one question.");
    expect(await statusOf(r.id)).toBe("resolved");
    expect(await mailsTo(tech, "request.requester_message.technician", "conversation")).toBe(1);
    const c = await completed("quiet", "canceled", 1);
    await email(c, `requester${MARK}`, "About the canceled one.");
    expect(await db.requestComment.count({ where: { requestId: c.id, body: { contains: "About the canceled one" } } })).toBe(1);
    expect(await mailsTo(tech, "request.requester_message.technician", "quiet")).toBe(0);
  });

  it("move a picked on-hold status on a reply, and leave the others", async () => {
    const hold = await db.status.findFirstOrThrow({ where: { stopTimer: true, statusType: { not: "COMPLETED" } } });
    await set({ onHoldReplyStatus: "open", onHoldReplyStatusIds: ["not-this-one"] });
    const r = await newRequest("on hold");
    await updateRequest(r.id, { statusId: hold.id }, SYSTEM_ACTOR, { freeMove: true });
    await addComment(r.id, { kind: "REQUESTER_MESSAGE", body: "Any news?" }, requester);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).statusId).toBe(hold.id);
    await set({ onHoldReplyStatus: "open", onHoldReplyStatusIds: [hold.id] });
    await addComment(r.id, { kind: "REQUESTER_MESSAGE", body: "Any news now?" }, requester);
    expect(await statusOf(r.id)).toBe("open");
    // And by email, through the intake's own decision.
    await updateRequest(r.id, { statusId: hold.id }, SYSTEM_ACTOR, { freeMove: true });
    await email(r, `requester${MARK}`, "Any news by mail?");
    expect(await statusOf(r.id)).toBe("open");
  });
});

describe("first response and notes", () => {
  it("count a technician's email reply by its own setting", async () => {
    await set({ firstResponseOnEmailReply: false, firstResponseOnPublicNote: true });
    const r = await newRequest("first response");
    await addComment(r.id, { kind: "NOTE", body: "From my mail client", isPublic: true, byEmail: true }, tech);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).firstRespondedAt).toBeNull();
    await addComment(r.id, { kind: "NOTE", body: "From the console", isPublic: true }, tech);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).firstRespondedAt).not.toBeNull();
  });

  it("email the technician of a note unless the box is unticked", async () => {
    await set({});
    const r = await newRequest("note mail");
    await addComment(r.id, { kind: "NOTE", body: "Quiet note", emailTechnician: false }, other);
    expect(await mailsTo(tech, "request.note.technician", "note mail")).toBe(0);
    await addComment(r.id, { kind: "NOTE", body: "Loud note" }, other);
    expect(await mailsTo(tech, "request.note.technician", "note mail")).toBe(1);
  });
});

describe("worklog timer", () => {
  it("logs operational minutes when non-operational hours are left out, clock minutes otherwise", async () => {
    const r = await newRequest("timer");
    const from = new Date(Date.now() - 3 * DAY);
    await set({ worklogIncludeNonOperational: false });
    await db.worklog.create({ data: { requestId: r.id, technicianId: tech.id!, startedAt: from } });
    await toggleTimer(r.id, tech);
    const expected = Math.max(1, businessMinutesBetween(from, new Date(), await loadCalendar(null)));
    const log = await db.worklog.findFirstOrThrow({ where: { requestId: r.id, endedAt: { not: null } } });
    expect(Math.abs((log.minutes ?? 0) - expected)).toBeLessThanOrEqual(1);
    await set({ worklogIncludeNonOperational: true });
    await db.worklog.create({ data: { requestId: r.id, technicianId: tech.id!, startedAt: from } });
    await toggleTimer(r.id, tech);
    const clock = await db.worklog.findFirstOrThrow({ where: { requestId: r.id, endedAt: { not: null }, NOT: { id: log.id } } });
    expect(Math.abs((clock.minutes ?? 0) - 3 * 24 * 60)).toBeLessThanOrEqual(1);
  });

  it("starts the owner's timer once on opening, and nobody else's", async () => {
    const r = await newRequest("auto start");
    await set({ worklogAutoStart: false });
    expect(await autoStartTimer(r.id, tech)).toBe(false);
    await set({ worklogAutoStart: true });
    expect(await autoStartTimer(r.id, other)).toBe(false);
    const [a, b] = await Promise.all([autoStartTimer(r.id, tech), autoStartTimer(r.id, tech)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(await db.worklog.count({ where: { requestId: r.id, technicianId: tech.id!, endedAt: null } })).toBe(1);
    const done = await completed("auto start done", "resolved", 1);
    expect(await autoStartTimer(done.id, tech)).toBe(false);
  });
});
