// Phase 237: a request's Stop timer and Start timer on real statuses and a real request: which the
// menu offers in each built-in status, and that moving to On Hold and back to Open pauses and
// resumes the request's clock, with the comments as the status change's reason.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { TIMER_TARGET, timerActionOf } from "@/lib/requests/request-timer";
import { createRequest, updateRequest } from "@/lib/requests/service";

const MARK = "@p237.int.test";
const P = "INTP237 ";
let requestId = "";
const actor = { id: "", name: "P237 Tech", type: "user" as const };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P237 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P237 Requester", userType: "REQUESTER" } });
  actor.id = t.id;
  requestId = (await createRequest({ kind: "INCIDENT", subject: `${P}timed`, requesterId: requester.id }, actor)).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const statusOf = (systemKey: string) => db.status.findFirstOrThrow({ where: { systemKey }, select: { id: true, statusType: true, stopTimer: true } });

describe("a request's own timer", () => {
  it("offers Stop in Open and In progress, Start in On Hold, nothing when closed", async () => {
    expect(timerActionOf(await statusOf("open"))).toBe("stop");
    expect(timerActionOf(await statusOf(TIMER_TARGET.stop))).toBe("start");
    expect(timerActionOf(await statusOf("closed"))).toBeNull();
  });

  it("pauses the clock when stopped and resumes it when started, keeping the comments", async () => {
    const [onHold, open] = await Promise.all([statusOf(TIMER_TARGET.stop), statusOf(TIMER_TARGET.start)]);
    await updateRequest(requestId, { statusId: onHold.id }, actor, { reason: "Waiting for the vendor" });
    const stopped = await db.request.findUniqueOrThrow({ where: { id: requestId }, select: { slaPausedAt: true, status: { select: { statusType: true, stopTimer: true } } } });
    expect(stopped.slaPausedAt).not.toBeNull();
    expect(timerActionOf(stopped.status)).toBe("start");
    const history = await db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId }, select: { changes: true } });
    expect(JSON.stringify(history.map((h) => h.changes))).toContain("Waiting for the vendor");

    await updateRequest(requestId, { statusId: open.id }, actor);
    const started = await db.request.findUniqueOrThrow({ where: { id: requestId }, select: { slaPausedAt: true, status: { select: { statusType: true, stopTimer: true } } } });
    expect(started.slaPausedAt).toBeNull();
    expect(timerActionOf(started.status)).toBe("stop");
  });
});
