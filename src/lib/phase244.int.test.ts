// Phase 244: a request's Time Elapsed Analysis on real history: assigning a technician and moving the
// status through the service record the changes the analysis rebuilds its stays from, by status, group
// and technician (unassigned counting as a value), and a completed request's life stops at completion.
// Minutes depend on the time of day in working hours, so only the shape is checked here.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRequest, updateRequest } from "@/lib/requests/service";
import { requestTimeElapsed } from "@/lib/requests/time-elapsed-data";

const MARK = "@p244.int.test";
const P = "INTP244 ";
let requestId = "";
let techName = "";
let groupName = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const statusId = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P244 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  techName = t.name;
  const group = await db.technicianGroup.create({ data: { name: `${P}Desktop`, members: { create: { userId: t.id } } } });
  groupName = group.name;
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P244 Requester", userType: "REQUESTER" } });
  const actor = { id: t.id, name: t.name, type: "user" as const };
  requestId = (await createRequest({ kind: "INCIDENT", subject: `${P}monitor`, requesterId: requester.id }, actor)).id;
  // Unassigned at first; then a group and a technician, a stay on hold, and back to work.
  await updateRequest(requestId, { groupId: group.id }, actor);
  await updateRequest(requestId, { technicianId: t.id }, actor);
  await updateRequest(requestId, { statusId: await statusId("on_hold") }, actor);
  await updateRequest(requestId, { statusId: await statusId("in_progress") }, actor);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a request's time elapsed", () => {
  it("rebuilds the stays by status, group and technician from what the service recorded", async () => {
    const t = await requestTimeElapsed(requestId);
    const statuses = t.byStatus.map((r) => r.value);
    expect(statuses).toEqual(expect.arrayContaining(["Open", "On Hold", "In Progress"]));
    expect(t.byStatus.find((r) => r.current)?.value).toBe("In Progress");
    expect(t.byStatus.find((r) => r.value === "On Hold")?.visits).toBe(1);
    // Unassigned (no group, no technician) at first, then assigned: both are values.
    expect(t.byGroup.map((r) => r.value)).toEqual(expect.arrayContaining([null, groupName]));
    expect(t.byGroup.find((r) => r.current)?.value).toBe(groupName);
    expect(t.byTechnician.map((r) => r.value)).toEqual(expect.arrayContaining([null, techName]));
    expect(t.byTechnician.find((r) => r.current)?.value).toBe(techName);
  });

  it("works out the totals, with the hold stay counted as on hold", async () => {
    const { summary, completed } = await requestTimeElapsed(requestId);
    expect(completed).toBe(false);
    // On hold once, so its time is a figure (perhaps zero minutes outside working hours), not "none".
    expect(summary.onHold).not.toBeNull();
    expect(summary.total).toBe(Math.max(0, summary.life - (summary.onHold ?? 0)));
    expect(summary.inGroups).not.toBeNull();
    expect(summary.byTechnicians).not.toBeNull();
    for (const v of [summary.life, summary.total, summary.onHold, summary.inGroups, summary.byTechnicians]) expect(v).toBeGreaterThanOrEqual(0);
  });

  it("stops a completed request's life at its completion", async () => {
    const t = await db.user.findFirstOrThrow({ where: { email: `tech${MARK}` } });
    await updateRequest(requestId, { statusId: await statusId("closed"), resolution: "P244 replaced the cable." }, { id: t.id, name: t.name, type: "user" });
    const closed = await db.request.findUniqueOrThrow({ where: { id: requestId }, select: { closedAt: true } });
    expect(closed.closedAt).not.toBeNull();
    const later = new Date(Date.now() + 30 * 86_400_000);
    const [now, thenLater] = [await requestTimeElapsed(requestId), await requestTimeElapsed(requestId, later)];
    expect(now.completed).toBe(true);
    // A month later, nothing has grown: the life ended when it closed.
    expect(thenLater.summary.life).toBe(now.summary.life);
    expect(thenLater.byStatus).toEqual(now.byStatus);
  });
});
