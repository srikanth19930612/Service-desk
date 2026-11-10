// Phase 120: the request's dates on the edit form. A technician sets the created date and the
// due dates by hand; the SLA's computed dates give way, history says so, and a stopped clock
// keeps the time left to the typed date.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p120.int.test";
const P = "INTP120 ";
let requester: Actor;
let tech: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `req${MARK}`, name: "P120 Requester" } });
  requester = { id: u.id, name: u.name, type: "user" };
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P120 Tech", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const day = 86_400_000;

describe("the dates a technician sets on the edit form", () => {
  it("are stored as typed, clear the overdue flag and go into the history", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Dates`, requesterId: requester.id! }, requester);
    await db.request.update({ where: { id: r.id }, data: { resolutionDueAt: new Date(Date.now() - day), isOverdue: true } });
    const due = new Date(Math.floor((Date.now() + 3 * day) / 60_000) * 60_000);
    const born = new Date(Math.floor((Date.now() - 2 * day) / 60_000) * 60_000);
    await updateRequest(r.id, { resolutionDueAt: due, responseDueAt: null, createdAt: born }, tech);
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(after.resolutionDueAt?.getTime()).toBe(due.getTime());
    expect(after.responseDueAt).toBeNull();
    expect(after.createdAt.getTime()).toBe(born.getTime());
    expect(after.isOverdue).toBe(false);
    const logs = await db.auditLog.findMany({ where: { entityId: r.id, action: "request.updated" } });
    const labels = logs.flatMap((l) => ((l.changes as { changes?: { label: string }[] } | null)?.changes ?? []).map((c) => c.label));
    expect(labels).toContain("Due by");
    expect(labels).toContain("Created date");
  });

  it("keep the time left to the typed due date while the clock is stopped", async () => {
    const onHold = await db.status.findFirstOrThrow({ where: { systemKey: "on_hold" } });
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}On hold`, requesterId: requester.id! }, requester);
    const due = new Date(Math.floor((Date.now() + 5 * day) / 60_000) * 60_000);
    await updateRequest(r.id, { statusId: onHold.id, resolutionDueAt: due }, tech);
    const held = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(held.resolutionDueAt?.getTime()).toBe(due.getTime());
    expect(held.slaPausedAt).not.toBeNull();
    expect(held.slaRemainingMinutes).toBeGreaterThan(0);
  });
});
