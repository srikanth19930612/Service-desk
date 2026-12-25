// Phase 261: the reference's ad-hoc delegation of one approval on the real request approvals: the
// approver hands it to someone, who decides or asks about it on their behalf; one hop; the approver
// acts as the settings allow and can always take it back; a delegate who cannot act, or ad-hoc
// delegation turned off, hands it back; the lists say the same as the checks; reminders reach the
// delegate.
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { actingForApproval, approvalScopeFor, delegatedByScope } from "@/lib/delegation";
import { pendingApprovalCount as countPending, pendingDecisions, pendingApprovalWhereIn } from "@/lib/my-approvals";
import { delegateApproval, takeBackApproval } from "@/lib/requests/approval-delegation";
import { onOperationalDay } from "@/lib/requests/approval-reminder-time";
import { loadCalendar } from "@/lib/requests/calendar";
import { askForInfo } from "@/lib/requests/need-info";
import { createRequest, type Actor } from "@/lib/requests/service";
import { decideApproval, sendApprovalReminders, submitForApproval } from "@/lib/requests/service-extras";
import { getSetting, saveSetting } from "@/lib/settings";

/** The count, with Home's list (Phase 435) checked against it each time: the same decisions, no more, no fewer. */
const pendingApprovalCount = async (userId: string) => {
  const [count, list] = await Promise.all([countPending(userId), pendingDecisions(userId, 500)]);
  expect(list).toHaveLength(count);
  return count;
};

const MARK = "@p261.int.test";
const P = "INTP261 ";
const EVENTS = ["approval.requested.approver", "approval.reminder.approver"];
const people: Record<"approver" | "delegate" | "other" | "requester", Actor & { id: string; email: string }> = {
  approver: { id: "", name: "P261 approver", type: "user", email: `approver${MARK}` },
  delegate: { id: "", name: "P261 delegate", type: "user", email: `delegate${MARK}` },
  other: { id: "", name: "P261 other", type: "user", email: `other${MARK}` },
  requester: { id: "", name: "P261 requester", type: "user", email: `requester${MARK}` },
};
let delegation: Awaited<ReturnType<typeof getSetting<"delegation">>>;
let approvals: Awaited<ReturnType<typeof getSetting<"approvals">>>;
let saved: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  delegation = await getSetting("delegation");
  approvals = await getSetting("approvals");
  saved = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients }));
  for (const event of EVENTS) {
    const data = { enabled: true, subject: `{{request.ref}} ${event}`, body: "x" };
    await db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
  }
  for (const p of Object.values(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await saveSetting("delegation", delegation);
  await saveSetting("approvals", approvals);
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

const set = (over: Partial<typeof delegation>) => saveSetting("delegation", { ...delegation, enabled: true, adHoc: true, originalApproverActs: true, approvals: "none", ...over });

/** A request waiting for the approver's decision. */
async function waiting(subject: string) {
  const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}${subject}`, requesterId: people.requester.id }, people.requester);
  await submitForApproval(r.id, [[people.approver.id]], people.requester);
  const a = await db.approval.findFirstOrThrow({ where: { stage: { requestId: r.id } } });
  return { r, a };
}

/** Whether the scope (lists) and the check (decisions) agree for this person and approval. */
async function canAct(approvalId: string, who: Actor & { id: string }) {
  const a = await db.approval.findUniqueOrThrow({ where: { id: approvalId }, select: { approverId: true, delegatedToId: true } });
  const check = Boolean(await actingForApproval(db, a, who.id));
  const listed = Boolean(await db.approval.findFirst({ where: { AND: [await approvalScopeFor(db, who.id), { id: approvalId }] }, select: { id: true } }));
  expect(listed).toBe(check);
  return check;
}

describe("ad-hoc delegation of one approval", () => {
  it("is refused while turned off, and to anyone but the approver", async () => {
    await set({ adHoc: false });
    const { a } = await waiting("off");
    await expect(delegateApproval(a.id, people.delegate.id, people.approver)).rejects.toThrow("Ad-hoc delegation of approvals is turned off.");
    await set({});
    await expect(delegateApproval(a.id, people.delegate.id, people.other)).rejects.toThrow("Only the approver can delegate this approval.");
    await expect(delegateApproval(a.id, people.approver.id, people.approver)).rejects.toThrow("Choose someone else.");
  });

  it("lets the delegate decide on the approver's behalf, one hop only, with history", async () => {
    await set({});
    const { r, a } = await waiting("decide");
    await delegateApproval(a.id, people.delegate.id, people.approver);
    expect(await db.emailMessage.count({ where: { entityId: r.id, toAddresses: { has: people.delegate.email }, subject: { endsWith: " approval.requested.approver" } } })).toBe(1);
    expect(await canAct(a.id, people.delegate)).toBe(true);
    expect(await canAct(a.id, people.other)).toBe(false);
    expect(await canAct(a.id, people.approver)).toBe(true);
    expect(await pendingApprovalCount(people.delegate.id)).toBeGreaterThanOrEqual(1);
    // The delegate cannot pass it on.
    await expect(delegateApproval(a.id, people.other.id, people.delegate)).rejects.toThrow("Only the approver can delegate this approval.");
    await askForInfo(a.id, "Which laptop?", people.delegate);
    await decideApproval(a.id, "APPROVED", null, people.delegate);
    const history = await db.auditLog.findMany({ where: { entityType: "Request", entityId: r.id, action: { in: ["approval.delegated", "approval.info_requested", "approval.approved"] } }, orderBy: { createdAt: "asc" } });
    expect(history.map((h) => h.action)).toEqual(["approval.delegated", "approval.info_requested", "approval.approved"]);
    expect(JSON.stringify(history[0].changes)).toContain("Delegated to P261 delegate");
    expect(JSON.stringify(history[2].changes)).toContain('"onBehalfOf":"P261 approver"');
    // Phase 262: decided, it cannot be taken back; the delegation stays on record.
    await expect(takeBackApproval(a.id, people.approver)).rejects.toThrow("This approval has been decided.");
  });

  it("keeps the approver out while they may not act, hands it back when the delegate cannot, and is always taken back", async () => {
    await set({ originalApproverActs: false });
    const { a } = await waiting("original waits");
    await delegateApproval(a.id, people.delegate.id, people.approver);
    expect(await canAct(a.id, people.approver)).toBe(false);
    await expect(decideApproval(a.id, "APPROVED", null, people.approver)).rejects.toThrow("This approval is assigned to someone else.");
    // Phase 262: out of their own list, it is in "Your delegated approvals" on My approvals, to take back.
    const handed = () => db.approval.count({ where: { AND: [pendingApprovalWhereIn(delegatedByScope(people.approver.id)), { id: a.id }] } });
    expect(await handed()).toBe(1);
    // A delegate who can no longer sign in hands it back.
    await db.user.update({ where: { id: people.delegate.id }, data: { loginEnabled: false } });
    try {
      expect(await canAct(a.id, people.approver)).toBe(true);
      expect(await canAct(a.id, people.delegate)).toBe(false);
    } finally {
      await db.user.update({ where: { id: people.delegate.id }, data: { loginEnabled: true } });
    }
    // Ad-hoc delegation turned off: it counts for nothing, and taking it back still works.
    await set({ adHoc: false, originalApproverActs: false });
    expect(await canAct(a.id, people.delegate)).toBe(false);
    expect(await canAct(a.id, people.approver)).toBe(true);
    await takeBackApproval(a.id, people.approver);
    expect((await db.approval.findUniqueOrThrow({ where: { id: a.id } })).delegatedToId).toBeNull();
    expect(await handed()).toBe(0);
    await expect(takeBackApproval(a.id, people.approver)).rejects.toThrow("This approval is not delegated.");
  });

  it("reminds the delegate as well as the approver", async () => {
    await set({});
    const { r, a } = await waiting("reminders");
    await delegateApproval(a.id, people.delegate.id, people.approver);
    await saveSetting("approvals", { ...approvals, reminderDays: 1, reminderWaitDays: 1, reminderHour: 10, reminderMinute: 0 });
    const cal = await loadCalendar(r.siteId);
    let at = DateTime.now().setZone(cal.timeZone).set({ hour: 10, minute: 5, second: 0, millisecond: 0 });
    while (!onOperationalDay(at.toJSDate(), cal)) at = at.plus({ days: 1 });
    const now = at.toJSDate();
    const longAgo = new Date(now.getTime() - 10 * 86_400_000);
    await db.approval.update({ where: { id: a.id }, data: { createdAt: longAgo } });
    await db.approvalStage.updateMany({ where: { requestId: r.id }, data: { activatedAt: longAgo } });
    await sendApprovalReminders(now);
    const mail = await db.emailMessage.findFirstOrThrow({ where: { entityId: r.id, subject: { endsWith: " approval.reminder.approver" } } });
    expect(mail.toAddresses).toEqual(expect.arrayContaining([people.approver.email, people.delegate.email]));
    // Pending approvals in scope count the same as the list.
    expect(await db.approval.count({ where: pendingApprovalWhereIn(await approvalScopeFor(db, people.delegate.id)) })).toBeGreaterThanOrEqual(1);
  });
});
