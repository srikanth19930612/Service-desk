// Phase 424: the monthly service report for a customer, against the database: what was raised and
// completed in the month, how the promised times were kept, the time logged, the visits and what
// is still open, for the reader's own rights only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveCustomer } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { monthRange } from "@/lib/reports/period";
import { runReport } from "@/lib/reports/run";
import { ReportConfigSchema } from "@/lib/reports/config";
import { createRequest, type Actor } from "@/lib/requests/service";
import { kept, monthlyServiceReport } from "@/lib/service-contracts/monthly-report";
import { markVisitDone, saveServiceContract, saveVisit } from "@/lib/service-contracts/service";
import { DAY_MS, isoDay } from "@/lib/service-contracts/terms";
import { appTimeZone } from "@/lib/time";

const MARK = "p424.int.test";
const P = "INTP424 ";
const HOUR = 3_600_000;
let admin: Actor;
const reader = (...modules: string[]) => ({ id: admin.id, name: "P424 Admin", grants: modules.map((module) => ({ module, action: "view", scope: "ALL" })), groupIds: [], siteIds: [] }) as never;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: `@${MARK}` } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const cids = (await db.customer.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((c) => c.id);
  const kids = (await db.serviceContract.findMany({ where: { customerId: { in: cids } }, select: { id: true } })).map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...cids, ...kids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: [...rids, ...kids] } } });
  await db.worklog.deleteMany({ where: { requestId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.serviceContract.deleteMany({ where: { id: { in: kids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.customer.deleteMany({ where: { id: { in: cids } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `admin@${MARK}`, name: "P424 Admin", userType: "TECHNICIAN" } });
  admin = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a promised time", () => {
  it("is kept, missed, or not yet either", () => {
    const due = new Date("2027-03-10T10:00:00Z");
    const before = new Date(due.getTime() - HOUR);
    const after = new Date(due.getTime() + HOUR);
    expect(kept([{ due, at: before }, { due, at: due }, { due, at: after }, { due: null, at: after }], after)).toEqual({ met: 2, missed: 1 });
    // Not done: missed once its time has passed, and nothing before that.
    expect(kept([{ due, at: null }], after)).toEqual({ met: 0, missed: 1 });
    expect(kept([{ due, at: null }], before)).toEqual({ met: 0, missed: 0 });
  });
});

describe("the monthly service report", () => {
  it("counts the month's requests, promises kept, time and visits for one customer", async () => {
    const zone = (await db.site.findFirst({ orderBy: { createdAt: "asc" }, select: { timeZone: true } }))?.timeZone ?? appTimeZone();
    const month = monthRange("lastMonth", zone);
    const mid = new Date(month.since.getTime() + 10 * DAY_MS);
    const site = await db.site.create({ data: { name: `${P}Plant` } });
    const saved = await saveCustomer(admin.id!, null, { name: `${P}Lakeside`, isActive: true, domains: [], siteIds: [site.id] });
    const other = await saveCustomer(admin.id!, null, { name: `${P}Elsewhere`, isActive: true, domains: [], siteIds: [] });
    if ("error" in saved || "error" in other) throw new Error("customers");
    const mine = await db.user.create({ data: { email: `r1@${MARK}`, name: "P424 Requester", customerId: saved.id, siteId: site.id } });
    const theirs = await db.user.create({ data: { email: `r2@${MARK}`, name: "P424 Other", customerId: other.id } });
    const raise = async (subject: string, requesterId: string, at: Date, dates: object) => {
      const made = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId } as never, admin, { source: "console" });
      await db.request.update({ where: { id: made.id }, data: { createdAt: at, responseDueAt: new Date(at.getTime() + HOUR), resolutionDueAt: new Date(at.getTime() + 4 * HOUR), firstRespondedAt: null, resolvedAt: null, ...dates } });
      return made.id;
    };
    // Answered and resolved in time.
    const quick = await raise("quick", mine.id, mid, { firstRespondedAt: new Date(mid.getTime() + HOUR / 2), resolvedAt: new Date(mid.getTime() + 2 * HOUR) });
    // Answered late and resolved late.
    await raise("slow", mine.id, mid, { firstRespondedAt: new Date(mid.getTime() + 2 * HOUR), resolvedAt: new Date(mid.getTime() + 8 * HOUR) });
    // Never answered, still open.
    await raise("waiting", mine.id, mid, {});
    // Raised the month before and resolved after the month: open at its end, not raised in it.
    await raise("old", mine.id, new Date(month.since.getTime() - 5 * DAY_MS), { firstRespondedAt: new Date(month.since.getTime() - 5 * DAY_MS + 1000), resolvedAt: new Date(month.until.getTime() + HOUR) });
    // Another customer's request never shows.
    await raise("not ours", theirs.id, mid, {});
    await db.worklog.create({ data: { requestId: quick, technicianId: admin.id!, startedAt: mid, endedAt: new Date(mid.getTime() + 90 * 60_000), minutes: 90 } });

    const today = new Date(`${isoDay(new Date())}T00:00:00Z`);
    const contract = await saveServiceContract(admin.id!, null, {
      name: `${P}AMC`,
      kind: "AMC",
      customerId: saved.id,
      startDate: new Date(today.getTime() - 200 * DAY_MS),
      endDate: new Date(today.getTime() + 200 * DAY_MS),
      visitsPerYear: 0,
      allSites: true,
      siteIds: [],
      slaIds: [],
      notifyDaysBefore: 30,
    });
    if ("error" in contract) throw new Error(JSON.stringify(contract.fieldErrors));
    const midDay = new Date(`${isoDay(new Date(mid.getTime() + DAY_MS / 2))}T00:00:00Z`);
    const nextDay = new Date(`${isoDay(new Date(month.until.getTime() + 20 * DAY_MS))}T00:00:00Z`);
    await saveVisit(admin.id!, contract.id, null, { plannedFor: midDay, siteId: site.id });
    await saveVisit(admin.id!, contract.id, null, { plannedFor: nextDay });
    const done = await db.serviceVisit.findFirstOrThrow({ where: { contractId: contract.id, plannedFor: midDay } });
    expect(await markVisitDone(admin.id!, done.id, { doneOn: midDay, note: "all checked" })).toEqual({ ok: true });

    const report = (await monthlyServiceReport(reader("requests", "contracts"), saved.id, null))!;
    expect(report.customer.name).toBe(`${P}Lakeside`);
    expect(report.month.label).toBe(month.label);
    expect(report).toMatchObject({ raised: 3, completed: 2, openAtEnd: 2, response: { met: 1, missed: 2 }, resolution: { met: 1, missed: 1 }, hoursLogged: 1.5 });
    expect(report.averageResolutionHours).toBeCloseTo(5);
    expect(report.completedList.map((r) => r.subject)).toEqual([`${P}quick`, `${P}slow`]);
    expect(report.openList.map((r) => r.subject).sort()).toEqual([`${P}old`, `${P}waiting`]);
    expect(report.contracts).toMatchObject([{ name: `${P}AMC`, kind: "AMC" }]);
    expect(report.visitsDone).toMatchObject([{ site: `${P}Plant`, note: "all checked" }]);
    expect(report.visitsMissed).toEqual([]);
    expect(report.visitsNext.some((v) => v.plannedFor.getTime() === nextDay.getTime())).toBe(true);

    // A month with nothing in it, a reader without the rights, and a customer that is not there.
    expect(await monthlyServiceReport(reader("requests", "contracts"), saved.id, "2019-01")).toMatchObject({ raised: 0, completed: 0, openAtEnd: 0, hoursLogged: 0, month: { label: "January 2019", previous: "2018-12", next: "2019-02" } });
    expect((await monthlyServiceReport(reader("requests"), saved.id, null))!.contracts).toBeNull();
    expect(await monthlyServiceReport(reader("contracts"), saved.id, null)).toBeNull();
    expect(await monthlyServiceReport(reader("requests", "contracts"), "nobody", null)).toBeNull();

    // The same month in the report builder: requests by customer, last month.
    const run = await runReport(ReportConfigSchema.parse({ dataset: "requests", type: "summary", groupBy: "customer", period: "lastMonth", filters: { customer: [saved.id, other.id] } }), reader("requests", "reports"));
    if (!run.ok || run.result.kind !== "summary") throw new Error("report");
    expect(run.periodLabel).toContain(month.label);
    expect(run.result.rows.map((r) => [r.label, r.value]).sort()).toEqual([
      [`${P}Elsewhere`, 1],
      [`${P}Lakeside`, 3],
    ]);
  });
});