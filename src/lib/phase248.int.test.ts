// Phase 248: a worklog logged with the resolution that closes a request: kept even when the desk
// blocks time on closed requests (Request settings), which still holds for time logged afterwards.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addWorklog } from "@/lib/requests/service-extras";
import { createRequest, updateRequest } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p248.int.test";
const P = "INTP248 ";
let requestId = "";
let actor = { id: "", name: "", type: "user" as const };
let before: Awaited<ReturnType<typeof getSetting<"requests">>>;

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
  before = await getSetting("requests");
  await saveSetting("requests", { ...before, blockWorklogOnClosed: true });
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P248 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  actor = { id: t.id, name: t.name, type: "user" };
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P248 Requester", userType: "REQUESTER" } });
  requestId = (await createRequest({ kind: "INCIDENT", subject: `${P}printer`, requesterId: requester.id }, actor)).id;
  const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
  await updateRequest(requestId, { statusId: closed.id, resolution: "P248 replaced the fuser." }, actor);
});

afterAll(async () => {
  await saveSetting("requests", before);
  await cleanup();
  await db.$disconnect();
});

describe("a worklog with the resolution", () => {
  it("is kept on the request the resolution closed", async () => {
    const log = await addWorklog(requestId, { minutes: 45, description: "With the resolution" }, actor, { useTimer: true, withResolution: true });
    expect(log).toMatchObject({ minutes: 45, technicianId: actor.id });
  });

  it("leaves the block on time logged after closing", async () => {
    await expect(addWorklog(requestId, { minutes: 10 }, actor)).rejects.toThrow("Time cannot be logged on a closed request.");
    expect(await db.worklog.count({ where: { requestId } })).toBe(1);
  });
});
