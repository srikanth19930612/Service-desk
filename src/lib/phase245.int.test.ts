// Phase 245: the reference's Add Worklog on real requests: time logged for another technician at their
// own or a given cost per hour, over an executed time, as the first response (once), and refused for
// anyone but an active technician; the person's own running timer is left alone when logging for
// someone else.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addWorklog, toggleTimer } from "@/lib/requests/service-extras";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p245.int.test";
const P = "INTP245 ";
let requestId = "";
let me = { id: "", name: "", type: "user" as const };
let colleague = "";
let requester = "";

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

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `me${MARK}`, name: "P245 Me", userType: "TECHNICIAN", costPerHour: "40.00", roles: { create: { roleId: admin.id } } } });
  me = { id: t.id, name: t.name, type: "user" };
  colleague = (await db.user.create({ data: { email: `colleague${MARK}`, name: "P245 Colleague", userType: "TECHNICIAN", costPerHour: "60.00" } })).id;
  requester = (await db.user.create({ data: { email: `req${MARK}`, name: "P245 Requester", userType: "REQUESTER" } })).id;
  requestId = (await createRequest({ kind: "INCIDENT", subject: `${P}printer`, requesterId: requester }, me)).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("adding a worklog as the reference does", () => {
  it("logs time for another technician over an executed time, at their cost per hour", async () => {
    const startedAt = new Date(Date.now() - 3 * 3_600_000);
    const endedAt = new Date(Date.now() - 3_600_000);
    const log = await addWorklog(requestId, { minutes: 90, startedAt, endedAt, technicianId: colleague, otherCharges: 10 }, me, { useTimer: true });
    expect(log).toMatchObject({ technicianId: colleague, minutes: 90, startedAt, endedAt });
    // 1.5 hours at the colleague's 60 an hour.
    expect(Number(log.cost)).toBe(90);
    expect(Number(log.otherCharges)).toBe(10);
    const entry = await db.auditLog.findFirstOrThrow({ where: { entityId: requestId, action: "worklog.added" }, orderBy: { createdAt: "desc" } });
    expect(entry.changes).toMatchObject({ minutes: 90, onBehalfOf: "P245 Colleague" });
  });

  it("takes a cost per hour given for the entry", async () => {
    const log = await addWorklog(requestId, { minutes: 30, ratePerHour: 100 }, me);
    expect(log.technicianId).toBe(me.id);
    expect(Number(log.cost)).toBe(50);
  });

  it("counts as the first response once, when asked", async () => {
    expect((await db.request.findUniqueOrThrow({ where: { id: requestId } })).firstRespondedAt).toBeNull();
    await addWorklog(requestId, { minutes: 5, firstResponse: true }, me);
    const first = (await db.request.findUniqueOrThrow({ where: { id: requestId } })).firstRespondedAt;
    expect(first).not.toBeNull();
    await addWorklog(requestId, { minutes: 5, firstResponse: true }, me);
    expect((await db.request.findUniqueOrThrow({ where: { id: requestId } })).firstRespondedAt).toEqual(first);
    const entries = await db.auditLog.findMany({ where: { entityId: requestId, action: "worklog.added" } });
    expect(entries.filter((e) => (e.changes as { firstResponse?: boolean }).firstResponse)).toHaveLength(1);
  });

  it("takes only an active technician as the owner", async () => {
    await expect(addWorklog(requestId, { minutes: 5, technicianId: requester }, me)).rejects.toThrow("Choose an active technician as the owner.");
    await db.user.update({ where: { id: colleague }, data: { isActive: false } });
    try {
      await expect(addWorklog(requestId, { minutes: 5, technicianId: colleague }, me)).rejects.toThrow("Choose an active technician as the owner.");
    } finally {
      await db.user.update({ where: { id: colleague }, data: { isActive: true } });
    }
  });

  it("leaves the person's running timer alone when logging for someone else", async () => {
    await toggleTimer(requestId, me);
    const running = () => db.worklog.findFirst({ where: { requestId, technicianId: me.id, endedAt: null } });
    expect(await running()).not.toBeNull();
    await addWorklog(requestId, { minutes: 20, technicianId: colleague }, me, { useTimer: true });
    expect(await running()).not.toBeNull();
    // Their own time is the timer's, and stops it (Phase 230).
    await addWorklog(requestId, { minutes: 20 }, me, { useTimer: true });
    expect(await running()).toBeNull();
  });
});
