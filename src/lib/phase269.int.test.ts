// Phase 269: the reference's free Comments on a request status change. A person's comment goes to the
// request's history with the change, or alone when nothing else changed (never lost, never for the
// system); the requester's history leaves it out; the reason the settings ask for keeps its rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { requesterHistory } from "@/lib/portal-history";
import { createRequest, SYSTEM_ACTOR, updateRequest } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p269.int.test";
const P = "INTP269 ";
let tech = { id: "", name: "", type: "user" as const };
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

const statusId = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;
const updates = (requestId: string) => db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId, action: "request.updated" }, orderBy: { createdAt: "asc" } });

beforeAll(async () => {
  await cleanup();
  settings = await getSetting("requests");
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P269 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  tech = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P269 Requester", userType: "REQUESTER" } })).id;
});

afterAll(async () => {
  await saveSetting("requests", settings);
  await cleanup();
  await db.$disconnect();
});

const newRequest = async (name: string) => (await createRequest({ kind: "INCIDENT", subject: `${P}${name}`, requesterId }, tech)).id;

describe("comments on a status change", () => {
  it("go to the history with the change, with no reason asked", async () => {
    await saveSetting("requests", { ...settings, statusChangeReason: "NONE", statusReasonRequired: false });
    const id = await newRequest("with change");
    await updateRequest(id, { statusId: await statusId("in_progress") }, tech, { reason: "Picked up from the queue", keepComment: true });
    const [entry] = await updates(id);
    expect(entry.changes).toMatchObject({ reason: "Picked up from the queue", changes: [expect.objectContaining({ field: "statusId" })] });
  });

  it("are kept when nothing else changed, for a person only, and stay out of the requester's history", async () => {
    await saveSetting("requests", { ...settings, statusChangeReason: "NONE", statusReasonRequired: false });
    const id = await newRequest("comment only");
    const status = (await db.request.findUniqueOrThrow({ where: { id } })).statusId;
    await updateRequest(id, { statusId: status }, tech, { reason: "Vendor called, nothing to change yet", keepComment: true });
    // Without keepComment (other flows), or from the system, nothing is written.
    await updateRequest(id, { statusId: status }, tech, { reason: "Not kept" });
    await updateRequest(id, { statusId: status }, SYSTEM_ACTOR, { reason: "Not kept either", keepComment: true });
    const entries = await updates(id);
    expect(entries.map((e) => e.changes)).toEqual([{ changes: [], reason: "Vendor called, nothing to change yet" }]);
    expect(entries[0].actorId).toBe(tech.id);
    const shown = requesterHistory(
      entries.map((e) => ({ ...e, actor: { name: tech.name } })),
      { viewerId: requesterId, properties: [], showApprovals: false, statusName: (n) => n },
    );
    expect(shown).toEqual([]);
  });

  it("keep the asked reason's rules: optional on other moves, required where asked", async () => {
    await saveSetting("requests", { ...settings, statusChangeReason: "ON_HOLD", statusReasonRequired: true });
    const id = await newRequest("asked");
    // Not an on-hold move: no reason needed, and a comment is kept.
    await updateRequest(id, { statusId: await statusId("in_progress") }, tech, { keepComment: true });
    await updateRequest(id, { statusId: await statusId("open") }, tech, { reason: "Back to the queue", keepComment: true });
    await expect(updateRequest(id, { statusId: await statusId("on_hold") }, tech, { keepComment: true })).rejects.toThrow("Say why the status changes.");
    await saveSetting("requests", { ...settings, statusChangeReason: "ANY", statusReasonRequired: true });
    await expect(updateRequest(id, { statusId: await statusId("in_progress") }, tech, { keepComment: true })).rejects.toThrow("Say why the status changes.");
    expect((await updates(id)).map((e) => (e.changes as { reason?: string }).reason ?? null)).toEqual([null, "Back to the queue"]);
  });
});
