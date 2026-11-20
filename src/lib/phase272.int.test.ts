// Phase 272: the request page's properties panel and Assign send only the properties changed on the
// page. A page drawn before someone else changed the request (here: picked it up) no longer puts
// the old technician back when it saves another property; a page that sends everything still would.
// A comment with nothing changed is still kept (Phase 269).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { quickPatch } from "@/lib/requests/quick-patch";
import { createRequest, updateRequest } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p272.int.test";
const P = "INTP272 ";
const by = (u: { id: string; name: string }) => ({ id: u.id, name: u.name, type: "user" as const });
let stale = { id: "", name: "", type: "user" as const };
let other = { id: "", name: "", type: "user" as const };
let requesterId = "";
let settings: Awaited<ReturnType<typeof getSetting<"requests">>>;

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

beforeAll(async () => {
  await cleanup();
  settings = await getSetting("requests");
  await saveSetting("requests", { ...settings, statusChangeReason: "NONE", statusReasonRequired: false });
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const make = async (key: string, name: string) => by(await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } }));
  stale = await make("stale", "P272 Stale");
  other = await make("other", "P272 Other");
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P272 Requester", userType: "REQUESTER" } })).id;
});

afterAll(async () => {
  await saveSetting("requests", settings);
  await cleanup();
  await db.$disconnect();
});

/** A new unassigned request, and the panel's fields as a page drew them then. */
async function drawn(name: string) {
  const { id } = await createRequest({ kind: "INCIDENT", subject: `${P}${name}`, requesterId }, stale);
  const r = await db.request.findUniqueOrThrow({ where: { id } });
  const page = { statusId: r.statusId, priorityId: r.priorityId ?? "", groupId: r.groupId ?? "", technicianId: r.technicianId ?? "", reason: "" };
  return { id, page };
}

const otherPriority = async (not: string) => (await db.priority.findFirstOrThrow({ where: { id: { not } }, orderBy: { name: "asc" } })).id;

describe("a page drawn before someone else changed the request", () => {
  it("saves only the property changed on it: the technician picked up meanwhile stays", async () => {
    const { id, page } = await drawn("panel");
    await updateRequest(id, { technicianId: other.id }, other);
    const priorityId = await otherPriority(page.priorityId);
    await updateRequest(id, quickPatch({ ...page, priorityId, changedOnly: "1", changed: "priorityId" }), stale, { keepComment: true });
    const now = await db.request.findUniqueOrThrow({ where: { id } });
    expect([now.technicianId, now.priorityId]).toEqual([other.id, priorityId]);
  });

  it("would put the old technician back if it sent every property", async () => {
    const { id, page } = await drawn("everything");
    await updateRequest(id, { technicianId: other.id }, other);
    await updateRequest(id, quickPatch({ ...page, priorityId: await otherPriority(page.priorityId) }), stale);
    expect((await db.request.findUniqueOrThrow({ where: { id } })).technicianId).toBeNull();
  });

  it("Assign with only the group changed keeps the technician", async () => {
    const { id, page } = await drawn("assign");
    await updateRequest(id, { technicianId: other.id }, other);
    const group = await db.technicianGroup.findFirstOrThrow({ where: page.groupId ? { id: { not: page.groupId } } : {}, orderBy: { name: "asc" } });
    await updateRequest(id, quickPatch({ groupId: group.id, technicianId: page.technicianId, changedOnly: "1", changed: "groupId" }), stale);
    const now = await db.request.findUniqueOrThrow({ where: { id } });
    expect([now.groupId, now.technicianId]).toEqual([group.id, other.id]);
  });

  it("keeps a comment saved with nothing else changed", async () => {
    const { id, page } = await drawn("comment");
    await updateRequest(id, { technicianId: other.id }, other);
    const patch = quickPatch({ ...page, reason: "Called the requester", changedOnly: "1", changed: "reason" });
    expect(patch).toEqual({});
    await updateRequest(id, patch, stale, { reason: "Called the requester", keepComment: true });
    const entries = await db.auditLog.findMany({ where: { entityId: id, action: "request.updated", actorId: stale.id } });
    expect(entries.map((e) => e.changes)).toEqual([{ changes: [], reason: "Called the requester" }]);
    expect((await db.request.findUniqueOrThrow({ where: { id } })).technicianId).toBe(other.id);
  });
});
