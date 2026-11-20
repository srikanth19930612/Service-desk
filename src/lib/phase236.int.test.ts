// Phase 236: the request page's "View Requests by" dialog on real requests: the requester's own
// requests in each view, newest first, a page at a time, within what the viewer may see.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { requesterRequests } from "@/lib/requests/requester-requests-data";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p236.int.test";
const P = "INTP236 ";
const ids: Record<string, string> = {};
let techId = "";
let requesterId = "";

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

/** The subjects (without the prefix) of a view's page, as the dialog gets them. */
async function shown(view: Parameters<typeof requesterRequests>[2], page = "1", who = techId) {
  const ctx = await loadUserContext(who);
  const result = await requesterRequests(ctx!, requesterId, view, page);
  return result && { total: result.total, page: result.page, subjects: result.rows.map((r) => r.subject.slice(P.length)) };
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P236 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P236 Requester", userType: "REQUESTER" } });
  const other = await db.user.create({ data: { email: `other${MARK}`, name: "P236 Other", userType: "REQUESTER" } });
  techId = t.id;
  requesterId = requester.id;
  const actor = { id: t.id, name: t.name, type: "user" as const };
  // Twelve of the requester's, created in this order (newest last), and one of someone else's.
  for (let i = 1; i <= 12; i++) ids[`r${i}`] = (await createRequest({ kind: "INCIDENT", subject: `${P}r${i}`, requesterId: requester.id }, actor)).id;
  ids.other = (await createRequest({ kind: "INCIDENT", subject: `${P}other`, requesterId: other.id }, actor)).id;
  const status = async (systemKey: string) => (await db.status.findFirstOrThrow({ where: { systemKey }, select: { id: true } })).id;
  await db.request.update({ where: { id: ids.r1 }, data: { statusId: await status("closed") } });
  await db.request.update({ where: { id: ids.r2 }, data: { statusId: await status("resolved") } });
  await db.request.update({ where: { id: ids.r3 }, data: { statusId: await status("on_hold") } });
  await db.request.update({ where: { id: ids.r4 }, data: { statusId: await status("in_progress") } });
  // One in the trash: never listed.
  await db.request.update({ where: { id: ids.r5 }, data: { isDeleted: true, deletedAt: new Date() } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the requester's requests dialog", () => {
  it("lists all the requester's requests, newest first, ten to a page, not the trash or anyone else's", async () => {
    const first = await shown("all");
    expect(first).toEqual({ total: 11, page: 1, subjects: ["r12", "r11", "r10", "r9", "r8", "r7", "r6", "r4", "r3", "r2"] });
    expect(await shown("all", "2")).toEqual({ total: 11, page: 2, subjects: ["r1"] });
    expect((await shown("all", "7"))!.page).toBe(2);
  });

  it("filters by the reference's views", async () => {
    expect((await shown("closed"))!.subjects).toEqual(["r1"]);
    expect((await shown("completed"))!.subjects).toEqual(["r2", "r1"]);
    expect((await shown("on_hold"))!.subjects).toEqual(["r3"]);
    expect((await shown("pending"))!.subjects).toEqual(["r12", "r11", "r10", "r9", "r8", "r7", "r6", "r4", "r3"]);
    // "Open" is the Open status itself: not the one in progress or on hold.
    expect((await shown("open"))!.subjects).toEqual(["r12", "r11", "r10", "r9", "r8", "r7", "r6"]);
  });

  it("shows each row as the dialog does", async () => {
    const ctx = await loadUserContext(techId);
    const result = await requesterRequests(ctx!, requesterId, "closed", "1");
    expect(result!.rows[0]).toMatchObject({ subject: `${P}r1`, requester: "P236 Requester", technician: null, status: expect.any(String) });
    expect(result!.rows[0].ref).toMatch(/\d+$/);
  });
});
