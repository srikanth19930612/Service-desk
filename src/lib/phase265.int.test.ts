// Phase 265: the reference's on-hold reports on real requests: the time under each on-hold status with
// the technician meanwhile (a hold during which the technician changed counts for both), the holds one
// by one in time order with the last one still running, requests never on hold left out, and only the
// requests the reader may see. Minutes depend on the time of day in working hours: only their shape is checked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { onHoldReport } from "@/lib/reports/on-hold-report";
import { timeElapsedReport } from "@/lib/reports/time-elapsed-report";
import { createRequest, updateRequest } from "@/lib/requests/service";

const MARK = "@p265.int.test";
const P = "INTP265 ";
const ids = { admin: "", other: "", outsider: "" };
let held = 0;
let never = 0;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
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
  const [admin, technician] = await Promise.all([db.role.findUniqueOrThrow({ where: { name: "Administrator" } }), db.role.findUniqueOrThrow({ where: { name: "Technician" } })]);
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P265 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  ids.admin = t.id;
  ids.other = (await db.user.create({ data: { email: `other${MARK}`, name: "P265 Other", userType: "TECHNICIAN" } })).id;
  // A technician in no group, with the ordinary technician role: they may not see these requests.
  ids.outsider = (await db.user.create({ data: { email: `outsider${MARK}`, name: "P265 Outsider", userType: "TECHNICIAN", roles: { create: { roleId: technician.id } } } })).id;
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P265 Requester", userType: "REQUESTER" } });
  const actor = { id: t.id, name: t.name, type: "user" as const };
  const a = await createRequest({ kind: "INCIDENT", subject: `${P}held`, requesterId: requester.id }, actor);
  await updateRequest(a.id, { technicianId: t.id }, actor);
  await updateRequest(a.id, { statusId: await statusId("on_hold") }, actor);
  // Given to someone else while on hold, then back to work, then on hold again (and left there).
  await updateRequest(a.id, { technicianId: ids.other }, actor);
  await updateRequest(a.id, { statusId: await statusId("in_progress") }, actor);
  await updateRequest(a.id, { statusId: await statusId("on_hold") }, actor);
  held = a.number;
  never = (await createRequest({ kind: "INCIDENT", subject: `${P}never`, requesterId: requester.id }, actor)).number;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const report = async (userId: string) => onHoldReport((await loadUserContext(userId))!, "last30");

describe("the on-hold reports", () => {
  it("give the time under on-hold with the technician meanwhile, a hold split where the technician changed", async () => {
    const { rows } = await report(ids.admin);
    const row = rows.find((r) => r.number === held)!;
    expect(row.subject).toBe(`${P}held`);
    const parts = row.parts.map((p) => [p.status, p.group, p.technician, p.times]).sort((x, y) => String(x[2]).localeCompare(String(y[2])));
    expect(parts).toEqual([
      ["On Hold", null, "P265 Other", 2],
      ["On Hold", null, "P265 Tech", 1],
    ]);
    for (const p of row.parts) expect(p.minutes).toBeGreaterThanOrEqual(0);
  });

  it("list each hold in time order, the last still running, with the technician it began with", async () => {
    const { rows, summary } = await report(ids.admin);
    const periods = rows.find((r) => r.number === held)!.periods;
    expect(periods.map((h) => [h.status, h.technician, h.ongoing])).toEqual([
      ["On Hold", "P265 Tech", false],
      ["On Hold", "P265 Other", true],
    ]);
    expect(periods[0].to.getTime()).toBeLessThanOrEqual(periods[1].from.getTime());
    // Counted as two holds of one request (other requests on hold in the period add their own).
    const onHold = summary.find((s) => s.status === "On Hold")!;
    expect(onHold.holds).toBeGreaterThanOrEqual(2);
    expect(onHold.requests).toBeGreaterThanOrEqual(1);
  });

  it("leave out requests never on hold, and those the reader may not see", async () => {
    expect((await report(ids.admin)).rows.map((r) => r.number)).not.toContain(never);
    expect((await report(ids.outsider)).rows.map((r) => r.number)).not.toContain(held);
  });

  it("keep the time-elapsed reports as they were (they share the loading)", async () => {
    const { rows } = await timeElapsedReport((await loadUserContext(ids.admin))!, "technician", "last30");
    expect(rows.find((r) => r.number === held)?.values.map((v) => v.value)).toEqual(expect.arrayContaining([null, "P265 Tech", "P265 Other"]));
    expect(rows.find((r) => r.number === held)?.values.find((v) => v.current)?.value).toBe("P265 Other");
  });
});
