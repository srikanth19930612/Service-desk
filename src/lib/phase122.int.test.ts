// Phase 122: a requester edits their own request on the template's requester view. The portal's
// edit is held to the view like a new request: a hidden field keeps its value, a bad choice is
// refused, a good one goes through with the requester's reason in the history.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { requesterEditable, requesterLayoutOf } from "@/lib/requests/form-layout";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p122.int.test";
const P = "INTP122 ";
let requester: Actor;
let techId = "";
let groupId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.technicianGroupMember.deleteMany({ where: { group: { name: { startsWith: P } } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `req${MARK}`, name: "P122 Requester" } });
  requester = { id: u.id, name: u.name, type: "user" };
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P122 Tech", userType: "TECHNICIAN" } })).id;
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Desk` } })).id;
  await db.technicianGroupMember.create({ data: { groupId, userId: techId } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a requester's edit on the requester view", () => {
  it("changes what the view lets them change, checks their choices and keeps the rest", async () => {
    const closed = await db.status.findFirstOrThrow({ where: { statusType: "COMPLETED" } });
    const layout = requesterLayoutOf({ sections: [{ title: "", left: ["statusId", "groupId", "technicianId", "priorityId", "modeId"], right: [] }], readOnly: [] });
    const template = await db.requestTemplate.create({ data: { name: `${P}Edit`, kind: "INCIDENT", requesterLayout: layout, fieldConfig: { modeId: { hidden: true, required: false } } } });
    const r = await createRequest({ kind: "INCIDENT", templateId: template.id, subject: `${P}Printer`, requesterId: requester.id! }, requester, { source: "portal" });
    // A portal request gets the "web form" mode on creation; the edit posts another one for the hidden field.
    const mode = await db.mode.findFirstOrThrow({ where: { isActive: true, NOT: { id: r.modeId ?? "" } } });
    const edit = (patch: Record<string, unknown>) =>
      updateRequest(r.id, { subject: `${P}Printer edited`, ...patch }, requester, { reason: "Edited by the requester", audience: "portal", form: true, portalFields: requesterEditable(layout) });
    await expect(edit({ statusId: closed.id })).rejects.toMatchObject({ fieldErrors: { statusId: ["Choose an open status."] } });
    await expect(edit({ technicianId: requester.id })).rejects.toMatchObject({ fieldErrors: { technicianId: ["Choose one of the technicians."] } });
    await expect(edit({ priorityId: "not-a-priority" })).rejects.toMatchObject({ fieldErrors: { priorityId: ["Choose one of the choices."] } });
    // A hidden field keeps its value whatever was posted; good choices go through.
    await edit({ groupId, technicianId: techId, modeId: mode.id });
    const saved = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(saved).toMatchObject({ subject: `${P}Printer edited`, groupId, technicianId: techId, modeId: r.modeId });
    const log = await db.auditLog.findFirst({ where: { entityId: r.id, action: "request.updated" }, orderBy: { createdAt: "desc" } });
    expect(log?.changes).toMatchObject({ reason: "Edited by the requester" });
  });
});
