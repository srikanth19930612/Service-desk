// Phase 91: the dashboard's trend widget (received, overdue and completed per day over a
// period) and the requests approaching their SLA, in the reference's three bands.
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { approachingSla, requestTrend, trendDays, trendPeriod } from "@/lib/dashboard-data";
import { createRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p91.int.test";
const P = "INTP91 ";
const ZONE = "Asia/Kolkata";
let actor: Actor;
let requesterId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { subject: { startsWith: P } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P91 Tech", userType: "TECHNICIAN" } });
  actor = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P91 Requester" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const mk = async (subject: string, data: Record<string, unknown>) => {
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId }, actor, { source: "console" });
  await db.request.update({ where: { id: r.id }, data });
  return r.id;
};

describe("trend periods", () => {
  it("cover the last 7 days, this week from its first day, this month, or all of last month", () => {
    // Wednesday 11 March 2026, mid-afternoon in India.
    const now = DateTime.fromISO("2026-03-11T15:00", { zone: ZONE }).toJSDate();
    const iso = (days: DateTime[]) => [days[0].toISODate(), days[days.length - 1].toISODate(), days.length];
    expect(iso(trendDays("last-week", now, ZONE))).toEqual(["2026-03-05", "2026-03-11", 7]);
    expect(iso(trendDays("this-week", now, ZONE, 1))).toEqual(["2026-03-09", "2026-03-11", 3]);
    expect(iso(trendDays("this-week", now, ZONE, 7))).toEqual(["2026-03-08", "2026-03-11", 4]);
    expect(iso(trendDays("this-month", now, ZONE))).toEqual(["2026-03-01", "2026-03-11", 11]);
    expect(iso(trendDays("last-month", now, ZONE))).toEqual(["2026-02-01", "2026-02-28", 28]);
    expect(trendPeriod("nonsense")).toBe("last-week");
    expect(trendPeriod("last-month")).toBe("last-month");
  });
});

describe("request trend", () => {
  it("counts requests received, missing their target and completed on each day", async () => {
    const now = new Date();
    const days = trendDays("last-week", now, ZONE);
    const at = (dayIndex: number, hour: number) => days[dayIndex].set({ hour }).toJSDate();
    const completed = await db.status.findFirstOrThrow({ where: { statusType: "COMPLETED", systemKey: "resolved" } });
    await mk("Received two days ago", { createdAt: at(4, 10), resolutionDueAt: null, isOverdue: false });
    await mk("Missed yesterday", { createdAt: at(1, 9), resolutionDueAt: at(5, 11), isOverdue: true });
    // Its target is today, still ahead or just passed: only an open request already past it counts.
    await mk("Resolved today", { createdAt: at(2, 9), statusId: completed.id, resolvedAt: at(6, 0), resolutionDueAt: null, isOverdue: false });
    await mk("Long ago", { createdAt: DateTime.fromJSDate(now).minus({ days: 30 }).toJSDate(), resolutionDueAt: null });

    const series = await requestTrend({ requesterId }, days, now);
    const by = Object.fromEntries(series.map((s) => [s.key, s.values]));
    expect(series.map((s) => s.key)).toEqual(["inbound", "overdue", "completed"]);
    expect(by.inbound).toEqual([0, 1, 1, 0, 1, 0, 0]);
    expect(by.overdue).toEqual([0, 0, 0, 0, 0, 1, 0]);
    expect(by.completed).toEqual([0, 0, 0, 0, 0, 0, 1]);
  });
});

describe("requests approaching their SLA", () => {
  it("fall into the 60, 120 and 180 minute bands, leaving out paused, overdue and later ones", async () => {
    const now = new Date();
    const inMin = (m: number) => new Date(now.getTime() + m * 60_000);
    await mk("Due in 30", { resolutionDueAt: inMin(30), isOverdue: false, slaPausedAt: null });
    await mk("Due in 45", { resolutionDueAt: inMin(45), isOverdue: false, slaPausedAt: null });
    await mk("Due in 90", { resolutionDueAt: inMin(90), isOverdue: false, slaPausedAt: null });
    await mk("Due in 170", { resolutionDueAt: inMin(170), isOverdue: false, slaPausedAt: null });
    await mk("Due in 200", { resolutionDueAt: inMin(200), isOverdue: false, slaPausedAt: null });
    await mk("Paused", { resolutionDueAt: inMin(20), isOverdue: false, slaPausedAt: now });
    const open = { requesterId, status: { statusType: "IN_PROGRESS" as const }, subject: { startsWith: `${P}Due` } };
    expect(await approachingSla(open, now)).toEqual([
      { minutes: 60, from: 0, value: 2 },
      { minutes: 120, from: 60, value: 1 },
      { minutes: 180, from: 120, value: 1 },
    ]);
    // The paused one is left out even without the subject filter.
    const all = await approachingSla({ requesterId, status: { statusType: "IN_PROGRESS" } }, now);
    expect(all[0].value).toBe(2);
  });
});
