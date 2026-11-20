// Phase 250: "Request ID starts with" on the real sequence: moved forward, the next request takes the
// number set (or a later one, should a request raised by another test meanwhile take it first), and
// any number behind the sequence or already used is refused.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { requestNumbering, setNextRequestNumber } from "@/lib/requests/request-numbering-data";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p250.int.test";
const P = "INTP250 ";
let actor = { id: "", name: "", type: "user" as const };
let requesterId = "";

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
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P250 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  actor = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P250 Requester", userType: "REQUESTER" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the next request number", () => {
  it("moves forward, and the next request takes it", async () => {
    const before = await requestNumbering();
    expect(before.next).toBeGreaterThan(before.highestUsed);
    const target = before.next + 25;
    expect(await setNextRequestNumber(String(target))).toEqual({ ok: true, next: target });
    expect((await requestNumbering()).next).toBeGreaterThanOrEqual(target);
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}numbered`, requesterId }, actor);
    expect(r.number).toBeGreaterThanOrEqual(target);
  });

  it("refuses a number behind the sequence or already used", async () => {
    const now = await requestNumbering();
    expect(await setNextRequestNumber(String(now.highestUsed))).toEqual({ error: expect.stringMatching(/ or higher: numbers only move forward/) });
    expect(await setNextRequestNumber(String(now.next - 1))).toEqual({ error: expect.stringMatching(/ or higher/) });
    expect(await setNextRequestNumber("ten")).toEqual({ error: "Enter a whole number." });
    // Nothing moved.
    expect((await requestNumbering()).next).toBeGreaterThanOrEqual(now.next);
  });
});
