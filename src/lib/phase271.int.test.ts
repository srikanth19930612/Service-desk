// Phase 271: the reference's "Time Elapsed by Changes in Status / Group / Technician" on real requests:
// each stay one by one in time order with who made its change (the first, who raised the request), the
// last running on while open and ending with a completed request's life; who raised it read from who
// created it when the history does not say; and each value's rows adding up to its line in the totals
// report (Phase 247), time and number of times, hold left out of group and technician time alike.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { timeChangesReport, timeElapsedReport, type ElapsedBy } from "@/lib/reports/time-elapsed-report";
import { createRequest, SYSTEM_ACTOR, updateRequest } from "@/lib/requests/service";

const MARK = "@p271.int.test";
const P = "INTP271 ";
const HOUR = 3_600_000;
const NOW = new Date();
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR);
const ids = { tech: "", second: "", worked: 0, closed: 0, quiet: 0 };

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const statusId = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;

/** Puts the request's raising and its updates (in order) at the given times. */
async function retime(requestId: string, raised: Date, updates: Date[]) {
  await db.request.update({ where: { id: requestId }, data: { createdAt: raised } });
  await db.auditLog.updateMany({ where: { entityId: requestId, action: "request.created" }, data: { createdAt: raised } });
  const entries = await db.auditLog.findMany({ where: { entityId: requestId, action: "request.updated" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } });
  expect(entries).toHaveLength(updates.length);
  for (const [i, e] of entries.entries()) await db.auditLog.update({ where: { id: e.id }, data: { createdAt: updates[i] } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const make = (key: string, name: string) => db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  const tech = await make("tech", "P271 Tech");
  const second = await make("second", "P271 Second");
  ids.tech = tech.id;
  ids.second = second.id;
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P271 Requester", userType: "REQUESTER" } });
  const by = (u: { id: string; name: string }) => ({ id: u.id, name: u.name, type: "user" as const });

  // Raised by Tech, picked up by Tech, put on hold by Second, back in progress by the system, given to Second.
  const w = await createRequest({ kind: "INCIDENT", subject: `${P}worked`, requesterId: requester.id }, by(tech));
  await updateRequest(w.id, { technicianId: tech.id }, by(tech));
  await updateRequest(w.id, { statusId: await statusId("on_hold") }, by(second));
  await updateRequest(w.id, { statusId: await statusId("in_progress") }, SYSTEM_ACTOR);
  await updateRequest(w.id, { technicianId: second.id }, by(second));
  await retime(w.id, ago(30), [ago(28), ago(26), ago(5), ago(2)]);
  ids.worked = w.number;

  // Closed by Second: its life ends there.
  const c = await createRequest({ kind: "INCIDENT", subject: `${P}closed`, requesterId: requester.id }, by(tech));
  await updateRequest(c.id, { statusId: await statusId("in_progress") }, by(second));
  await retime(c.id, ago(20), [ago(10)]);
  const closedAt = ago(3);
  await db.request.update({ where: { id: c.id }, data: { statusId: await statusId("closed"), closedAt } });
  await db.auditLog.create({
    data: { actorId: second.id, actorType: "user", action: "request.updated", entityType: "Request", entityId: c.id, createdAt: closedAt, changes: { changes: [{ field: "statusId", label: "Status", from: "In Progress", to: "Closed" }] } },
  });
  ids.closed = c.number;

  // Its history does not say who raised it: who created it does.
  const q = await createRequest({ kind: "INCIDENT", subject: `${P}quiet`, requesterId: requester.id }, by(second));
  await db.auditLog.deleteMany({ where: { entityId: q.id, action: "request.created" } });
  ids.quiet = q.number;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const viewer = async () => (await loadUserContext(ids.tech))!;
const changesOf = async (by: ElapsedBy, number: number) => (await timeChangesReport(await viewer(), by, "last30", NOW)).rows.find((r) => r.number === number)!.changes;
const brief = (list: Awaited<ReturnType<typeof changesOf>>) => list.map((c) => [c.value, c.by, c.first, c.ongoing, c.ended]);

describe("time elapsed by changes", () => {
  it("lists each status in time order, with who changed it, the first raised and the last running on", async () => {
    const list = await changesOf("status", ids.worked);
    expect(brief(list)).toEqual([
      ["Open", "P271 Tech", true, false, false],
      ["On Hold", "P271 Second", false, false, false],
      ["In Progress", "System", false, true, false],
    ]);
    expect(list.map((c) => c.from)).toEqual([ago(30), ago(26), ago(5)]);
    expect(list.map((c) => c.to)).toEqual([ago(26), ago(5), NOW]);
  });

  it("lists each technician and group the same way", async () => {
    expect(brief(await changesOf("technician", ids.worked))).toEqual([
      [null, "P271 Tech", true, false, false],
      ["P271 Tech", "P271 Tech", false, false, false],
      ["P271 Second", "P271 Second", false, true, false],
    ]);
    expect(brief(await changesOf("group", ids.worked))).toEqual([[null, "P271 Tech", true, true, false]]);
  });

  it("ends with a completed request's life: its closing status has no time, its technician stops there", async () => {
    const status = await changesOf("status", ids.closed);
    expect(brief(status)).toEqual([
      ["Open", "P271 Tech", true, false, false],
      ["In Progress", "P271 Second", false, false, false],
      ["Closed", "P271 Second", false, false, true],
    ]);
    expect(status[2].minutes).toBe(0);
    const technician = await changesOf("technician", ids.closed);
    expect(technician).toEqual([expect.objectContaining({ value: null, ongoing: false, ended: false, to: ago(3) })]);
  });

  it("reads who raised a request from who created it when its history does not say", async () => {
    expect(brief(await changesOf("status", ids.quiet))).toEqual([["Open", "P271 Second", true, true, false]]);
  });

  it("adds up, value by value, to the totals report: time and number of times, hold left out alike", async () => {
    const user = await viewer();
    for (const by of ["status", "group", "technician"] as const) {
      const totals = (await timeElapsedReport(user, by, "last30", NOW)).rows;
      const changes = (await timeChangesReport(user, by, "last30", NOW)).rows;
      for (const number of [ids.worked, ids.closed, ids.quiet]) {
        const sums = new Map<string | null, { minutes: number; visits: number }>();
        for (const c of changes.find((r) => r.number === number)!.changes) {
          const s = sums.get(c.value) ?? { minutes: 0, visits: 0 };
          s.minutes += c.minutes;
          s.visits += 1;
          sums.set(c.value, s);
        }
        const expected = totals.find((r) => r.number === number)!.values.map((v) => [v.value, v.minutes, v.visits]);
        expect([...sums].map(([value, s]) => [value, s.minutes, s.visits]).sort(), `${by} of #${number}`).toEqual(expected.sort());
      }
    }
  });
});
