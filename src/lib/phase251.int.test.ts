// Phase 251: approval reminders as the reference's Approval Reminder Settings, on the real job:
// counted from when the approver's stage became active, only in the set quarter hour, only on
// operational days of the request site's calendar, once a day and at most the set number of times.
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { onOperationalDay } from "@/lib/requests/approval-reminder-time";
import type { BusinessCalendar } from "@/lib/requests/business-hours";
import { loadCalendar } from "@/lib/requests/calendar";
import { createRequest, type Actor } from "@/lib/requests/service";
import { decideApproval, sendApprovalReminders, submitForApproval } from "@/lib/requests/service-extras";
import { getSetting, saveSetting, SETTINGS } from "@/lib/settings";

const MARK = "@p251.int.test";
const P = "INTP251 ";
const people: Record<"tech" | "first" | "second" | "requester", Actor & { id: string }> = {
  tech: { id: "", name: "P251 Tech", type: "user" },
  first: { id: "", name: "P251 First approver", type: "user" },
  second: { id: "", name: "P251 Second approver", type: "user" },
  requester: { id: "", name: "P251 Requester", type: "user" },
};
let original: Awaited<ReturnType<typeof getSetting<"approvals">>>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

/** 10:05 on the first day from `from` (inclusive) that is, or is not, an operational day of `cal`. */
function tenFive(cal: BusinessCalendar, from: DateTime, operational = true) {
  let t = from.setZone(cal.timeZone).set({ hour: 10, minute: 5, second: 0, millisecond: 0 });
  for (let i = 0; i < 14; i++, t = t.plus({ days: 1 })) if (onOperationalDay(t.toJSDate(), cal) === operational) return t;
  return null;
}

const count = async (id: string) => (await db.approval.findUniqueOrThrow({ where: { id } })).reminderCount;

beforeAll(async () => {
  await cleanup();
  original = await getSetting("approvals");
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  for (const [key, p] of Object.entries(people)) {
    p.id = (await db.user.create({ data: { email: `${key}${MARK}`, name: p.name, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN", ...(key === "tech" ? { roles: { create: { roleId: admin.id } } } : {}) } })).id;
  }
  // Two reminders at most, at 10:00, after more than one operational day without action.
  await saveSetting("approvals", { ...original, autoApproveRequester: false, autoApproveTechnician: false, autoApproveEarlier: false, reminderDays: 2, reminderWaitDays: 1, reminderHour: 10, reminderMinute: 0 });
});

afterAll(async () => {
  await saveSetting("approvals", original);
  await cleanup();
  await db.$disconnect();
});

describe("approval reminder settings", () => {
  it("default to the reference's first choices and accept only quarter hours", () => {
    const defaults = SETTINGS.approvals.parse({});
    expect(defaults).toMatchObject({ reminderDays: 0, reminderWaitDays: 1, reminderHour: 9, reminderMinute: 0 });
    expect(SETTINGS.approvals.safeParse({ reminderMinute: 10 }).success).toBe(false);
    expect(SETTINGS.approvals.safeParse({ reminderWaitDays: 0 }).success).toBe(false);
  });
});

describe("approval reminders", () => {
  it("wait from when the approver's stage became active, then go once an operational day in the set quarter hour", async () => {
    const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}two stages`, requesterId: people.requester.id }, people.tech);
    await submitForApproval(r.id, [[people.first.id], [people.second.id]], people.tech);
    const stages = await db.approvalStage.findMany({ where: { requestId: r.id }, orderBy: { stage: "asc" }, include: { approvals: true } });
    expect(stages[0].activatedAt).not.toBeNull();
    expect(stages[1].activatedAt).toBeNull();
    await decideApproval(stages[0].approvals[0].id, "APPROVED", null, people.first);
    const second = await db.approvalStage.findUniqueOrThrow({ where: { id: stages[1].id }, include: { approvals: true } });
    expect(second.isActive).toBe(true);
    expect(second.activatedAt).not.toBeNull();
    const approvalId = second.approvals[0].id;

    const cal = await loadCalendar(r.siteId);
    const day1 = tenFive(cal, DateTime.now())!;
    const now = day1.toJSDate();
    const longAgo = new Date(now.getTime() - 10 * 86_400_000);
    // Raised long ago, but the second stage was only just reached: not yet.
    await db.approval.update({ where: { id: approvalId }, data: { createdAt: longAgo } });
    await db.approvalStage.update({ where: { id: second.id }, data: { activatedAt: new Date(now.getTime() - 60 * 60_000) } });
    await sendApprovalReminders(now);
    expect(await count(approvalId)).toBe(0);

    // Waiting long enough, but not at the set time: not yet.
    await db.approvalStage.update({ where: { id: second.id }, data: { activatedAt: longAgo } });
    await sendApprovalReminders(day1.set({ minute: 25 }).toJSDate());
    expect(await count(approvalId)).toBe(0);

    // At the set time: reminded, once that day.
    await sendApprovalReminders(now);
    expect(await count(approvalId)).toBe(1);
    await sendApprovalReminders(day1.set({ minute: 10 }).toJSDate());
    expect(await count(approvalId)).toBe(1);

    // Not on a day that is not operational (when the calendar has one).
    const off = tenFive(cal, day1.plus({ days: 1 }), false);
    if (off) {
      await sendApprovalReminders(off.toJSDate());
      expect(await count(approvalId)).toBe(1);
    }

    // The next operational day: the second and last reminder.
    const day2 = tenFive(cal, day1.plus({ days: 1 }))!;
    await sendApprovalReminders(day2.toJSDate());
    expect(await count(approvalId)).toBe(2);
    const day3 = tenFive(cal, day2.plus({ days: 1 }))!;
    await sendApprovalReminders(day3.toJSDate());
    expect(await count(approvalId)).toBe(2);
  });

  it("send nothing when switched off", async () => {
    const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}off`, requesterId: people.requester.id }, people.tech);
    await submitForApproval(r.id, [[people.second.id]], people.tech);
    const a = await db.approval.findFirstOrThrow({ where: { stage: { requestId: r.id } } });
    const now = tenFive(await loadCalendar(r.siteId), DateTime.now())!.toJSDate();
    const longAgo = new Date(now.getTime() - 10 * 86_400_000);
    await db.approval.update({ where: { id: a.id }, data: { createdAt: longAgo } });
    await db.approvalStage.updateMany({ where: { requestId: r.id }, data: { activatedAt: longAgo } });
    const rules = await getSetting("approvals");
    await saveSetting("approvals", { ...rules, reminderDays: 0 });
    try {
      expect(await sendApprovalReminders(now)).toBe(0);
      expect(await count(a.id)).toBe(0);
    } finally {
      await saveSetting("approvals", rules);
    }
  });
});
