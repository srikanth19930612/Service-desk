// Phase 60: Need more info on request approvals, and @mentions in request notes.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDelegation } from "@/lib/delegation";
import { mentionCandidates } from "@/lib/requests/mentions";
import { answerInfo, askForInfo, openInfoQuestions } from "@/lib/requests/need-info";
import { addComment, createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { decideApproval, sendApprovalReminders, submitForApproval } from "@/lib/requests/service-extras";
import { getSetting, saveSetting } from "@/lib/settings";
import { onOperationalDay } from "@/lib/requests/approval-reminder-time";
import { loadCalendar } from "@/lib/requests/calendar";
import { DateTime } from "luxon";

const MARK = "@p60.int.test";
const P = "INTP60 ";
const EVENTS = ["request.approval.need_info.requester", "approval.info_answered.approver", "request.mention.user", "request.note.technician", "request.note.followers"];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];
let originalApprovals: Awaited<ReturnType<typeof getSetting<"approvals">>>;
let groupId = "";

const actorOf = (p: Person): Actor & { id: string } => ({ id: p.id, name: p.name, type: "user" });
const setRule = (event: string) => {
  const data = { enabled: true, subject: `{{request.ref}} ${event}`, body: "{{approval.question}}|{{approval.answer}}|{{comment.body}}" };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const mails = (who: string, event: string, requestId: string) =>
  db.emailMessage.findMany({ where: { toAddresses: { has: `${who}${MARK}` }, subject: { endsWith: ` ${event}` }, entityId: requestId }, select: { textBody: true } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: uids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const ids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.approvalDelegation.deleteMany({ where: { delegatorId: { in: uids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  saved = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients }));
  originalApprovals = await getSetting("approvals");
  const tech = await db.role.findUniqueOrThrow({ where: { name: "Technician" } });
  for (const name of ["agent", "approver", "cover", "requester", "seer", "blind", "follower"]) people[name] = { id: "", name: `P60 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const [key, p] of Object.entries(people)) {
    p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN", ...(key === "seer" || key === "blind" ? { roles: { create: { roleId: tech.id } } } : {}) } })).id;
  }
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Group`, members: { create: [{ userId: people.seer.id }] } } })).id;
  for (const e of EVENTS) await setRule(e);
});

afterAll(async () => {
  await saveSetting("approvals", originalApprovals);
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

const newRequest = (subject: string, extra: object = {}) =>
  createRequest({ kind: "SERVICE_REQUEST", subject: `${P}${subject}`, requesterId: people.requester.id, ...extra }, actorOf(people.agent), { source: "console" });

async function awaitingApproval(subject: string) {
  const r = await newRequest(subject);
  await submitForApproval(r.id, [[people.approver.id]], actorOf(people.agent));
  const a = await db.approval.findFirstOrThrow({ where: { stage: { requestId: r.id } } });
  return { r, approvalId: a.id };
}

describe("need more info", () => {
  it("asks the requester, takes one answer, tells the approver, and allows a second question after it", async () => {
    const { r, approvalId } = await awaitingApproval("Laptop upgrade");
    await expect(askForInfo(approvalId, " ", actorOf(people.approver))).rejects.toThrow(/question/);
    await expect(askForInfo(approvalId, "Why?", actorOf(people.agent))).rejects.toThrow(/someone else/);
    await askForInfo(approvalId, "Which model do you need?", actorOf(people.approver));
    await expect(askForInfo(approvalId, "And when?", actorOf(people.approver))).rejects.toThrow(/already asked/);
    expect((await mails("requester", "request.approval.need_info.requester", r.id))[0].textBody).toContain("Which model do you need?");
    expect(await openInfoQuestions(r.id)).toHaveLength(1);

    await expect(answerInfo(approvalId, "The 14 inch one.", actorOf(people.agent))).rejects.toThrow(/Only the requester/);
    await answerInfo(approvalId, "The 14 inch one.", actorOf(people.requester));
    await expect(answerInfo(approvalId, "Again", actorOf(people.requester))).rejects.toThrow(/no longer needs/);
    expect((await mails("approver", "approval.info_answered.approver", r.id))[0].textBody).toContain("Which model do you need?|The 14 inch one.");
    // The answer is not a requester message: no reply mails, no reopen.
    expect(await db.requestComment.count({ where: { requestId: r.id } })).toBe(0);
    expect(await openInfoQuestions(r.id)).toHaveLength(0);

    await askForInfo(approvalId, "And by when?", actorOf(people.approver));
    // Still decidable while a question is open; the question then no longer waits.
    await decideApproval(approvalId, "APPROVED", null, actorOf(people.approver));
    expect(await openInfoQuestions(r.id)).toHaveLength(0);
    await expect(answerInfo(approvalId, "Friday", actorOf(people.requester))).rejects.toThrow(/no longer needs/);
  });

  it("a question asked by a delegate goes back to the delegate and the approver", async () => {
    const { r, approvalId } = await awaitingApproval("Delegated");
    await addDelegation(people.approver.id, { delegateId: people.cover.id, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 3_600_000), reason: null });
    await askForInfo(approvalId, "Is this for the new hire?", actorOf(people.cover));
    await answerInfo(approvalId, "Yes.", actorOf(people.requester));
    expect(await mails("cover", "approval.info_answered.approver", r.id)).toHaveLength(1);
    expect(await mails("approver", "approval.info_answered.approver", r.id)).toHaveLength(1);
  });

  it("cannot be answered once the request is canceled, and pauses approval reminders", async () => {
    const { r, approvalId } = await awaitingApproval("Canceled meanwhile");
    await askForInfo(approvalId, "Still needed?", actorOf(people.approver));
    // A control approval with no question, so the run below is known to send reminders.
    const control = await awaitingApproval("Control");
    // Phase 251: 10:05 on an operational day of the request site's calendar, whatever day the test runs.
    const cal = await loadCalendar(control.r.siteId);
    let at = DateTime.now().setZone(cal.timeZone).set({ hour: 10, minute: 5, second: 0, millisecond: 0 });
    while (!onOperationalDay(at.toJSDate(), cal)) at = at.plus({ days: 1 });
    const now = at.toJSDate();
    const longAgo = new Date(now.getTime() - 10 * 86_400_000);
    await saveSetting("approvals", { ...originalApprovals, reminderDays: 3, reminderWaitDays: 1, reminderHour: 10, reminderMinute: 0 });
    await db.approval.updateMany({ where: { id: { in: [approvalId, control.approvalId] } }, data: { createdAt: longAgo } });
    await db.approvalStage.updateMany({ where: { requestId: { in: [r.id, control.r.id] } }, data: { activatedAt: longAgo } });
    await sendApprovalReminders(now);
    expect((await db.approval.findUniqueOrThrow({ where: { id: control.approvalId } })).reminderCount).toBe(1);
    expect((await db.approval.findUniqueOrThrow({ where: { id: approvalId } })).reminderCount).toBe(0);
    const canceled = await db.status.findUniqueOrThrow({ where: { systemKey: "canceled" } });
    await updateRequest(r.id, { statusId: canceled.id }, actorOf(people.agent), { freeMove: true });
    await expect(answerInfo(approvalId, "No", actorOf(people.requester))).rejects.toThrow(/no longer needs/);
  });
});

describe("@mentions in notes", () => {
  it("mail only technicians who may see the request and whose name stays in the note, once", async () => {
    const r = await newRequest("Mentions", { groupId, technicianId: people.seer.id });
    await db.requestFollower.create({ data: { requestId: r.id, userId: people.follower.id } });
    const candidates = await mentionCandidates(r.id, people.agent.id);
    expect(candidates.map((c) => c.id)).toContain(people.seer.id);
    expect(candidates.map((c) => c.id)).not.toContain(people.blind.id);

    const note = await addComment(
      r.id,
      { kind: "NOTE", body: `Please check @[${people.seer.name}] and @[${people.blind.name}].`, mentionIds: [people.seer.id, people.blind.id, people.follower.id, "forged-id"] },
      actorOf(people.agent),
    );
    // follower was sent as an id but is not named in the text; blind cannot see the request.
    expect(note.mentionIds).toEqual([people.seer.id]);
    const told = await mails("seer", "request.mention.user", r.id);
    expect(told).toHaveLength(1);
    expect(told[0].textBody).toContain(`@${people.seer.name}`);
    expect(told[0].textBody).not.toContain("@[");
    // The assigned technician was mentioned, so the generic note mail is not sent twice.
    expect(await mails("seer", "request.note.technician", r.id)).toHaveLength(0);
    expect(await mails("blind", "request.mention.user", r.id)).toHaveLength(0);
    expect(await mails("follower", "request.note.followers", r.id)).toHaveLength(1);

    // The author is never mentioned, and replies take no mentions.
    const own = await addComment(r.id, { kind: "NOTE", body: `@[${people.agent.name}] reminder`, mentionIds: [people.agent.id] }, actorOf(people.agent));
    expect(own.mentionIds).toEqual([]);
  });
});
