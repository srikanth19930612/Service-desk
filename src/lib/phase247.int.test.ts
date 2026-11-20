// Phase 247: the reference's "Total Time Elapsed under each Status / Group / Technician" on real
// requests: each request's values rebuilt from its history, the totals across requests, and the period
// on the date raised. Minutes depend on the time of day in working hours, so only the shape is checked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { timeElapsedReport } from "@/lib/reports/time-elapsed-report";
import { createRequest, updateRequest } from "@/lib/requests/service";

const MARK = "@p247.int.test";
const P = "INTP247 ";
let adminId = "";
let assigned = 0;
let unassigned = 0;
let old = 0;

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

const statusId = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P247 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  adminId = t.id;
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P247 Requester", userType: "REQUESTER" } });
  const actor = { id: t.id, name: t.name, type: "user" as const };
  const a = await createRequest({ kind: "INCIDENT", subject: `${P}assigned`, requesterId: requester.id }, actor);
  await updateRequest(a.id, { technicianId: t.id }, actor);
  await updateRequest(a.id, { statusId: await statusId("on_hold") }, actor);
  await updateRequest(a.id, { statusId: await statusId("in_progress") }, actor);
  assigned = a.number;
  unassigned = (await createRequest({ kind: "INCIDENT", subject: `${P}unassigned`, requesterId: requester.id }, actor)).number;
  const o = await createRequest({ kind: "INCIDENT", subject: `${P}old`, requesterId: requester.id }, actor);
  await db.request.update({ where: { id: o.id }, data: { createdAt: new Date(Date.now() - 60 * 86_400_000) } });
  old = o.number;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const report = async (by: "status" | "group" | "technician", period: "last30" | "all") => timeElapsedReport((await loadUserContext(adminId))!, by, period);

describe("total time elapsed under each value", () => {
  it("rebuilds each request's statuses from its history", async () => {
    const { rows } = await report("status", "last30");
    const row = rows.find((r) => r.number === assigned)!;
    expect(row.subject).toBe(`${P}assigned`);
    expect(row.values.map((v) => v.value)).toEqual(expect.arrayContaining(["Open", "On Hold", "In Progress"]));
    expect(row.values.find((v) => v.current)?.value).toBe("In Progress");
    expect(rows.find((r) => r.number === unassigned)?.values.map((v) => v.value)).toEqual(["Open"]);
  });

  it("counts unassigned time as a value, and adds up the requests at each technician", async () => {
    const { rows, summary } = await report("technician", "last30");
    expect(rows.find((r) => r.number === assigned)?.values.map((v) => v.value)).toEqual(expect.arrayContaining([null, "P247 Tech"]));
    expect(rows.find((r) => r.number === unassigned)?.values).toEqual([expect.objectContaining({ value: null, visits: 1, current: true })]);
    expect(summary.find((s) => s.value === "P247 Tech")).toMatchObject({ requests: 1, visits: 1 });
    for (const s of summary) expect(s.minutes).toBeGreaterThanOrEqual(0);
  });

  it("takes the requests raised in the period, the newest 500 at most", async () => {
    expect((await report("group", "last30")).rows.map((r) => r.number)).not.toContain(old);
    const all = await report("group", "all");
    // The development database holds many test requests: past 500 the oldest are left out (and said so).
    if (all.capped) expect(all.rows).toHaveLength(500);
    else expect(all.rows.map((r) => r.number)).toContain(old);
    expect(all.rows.map((r) => r.number)).toContain(assigned);
  });
});
