// Phase 113: a requester view may offer Status, Mode, Level, Group and Technician. A field the
// view lets the requester fill in is kept on the request; one it does not is ignored however it
// is posted; the statuses offered are the open ones.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { readRequesterFields, requesterEditable, requesterLayoutOf } from "@/lib/requests/form-layout";
import { loadRequesterOptions } from "@/lib/requests/options";
import { createRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p113.int.test";
const P = "INTP113 ";
let requester: Actor;
let techId = "";
let groupId = "";
let otherGroupId = "";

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
  const u = await db.user.create({ data: { email: `req${MARK}`, name: "P113 Requester" } });
  requester = { id: u.id, name: u.name, type: "user" };
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P113 Tech", userType: "TECHNICIAN" } })).id;
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Desk` } })).id;
  otherGroupId = (await db.technicianGroup.create({ data: { name: `${P}Other` } })).id;
  await db.technicianGroupMember.create({ data: { groupId, userId: techId } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a requester view with assignment fields", () => {
  it("keeps what the requester may fill in and ignores the rest", async () => {
    const onHold = await db.status.findFirstOrThrow({ where: { systemKey: "on_hold" } });
    const layout = requesterLayoutOf({ sections: [{ title: "", left: ["groupId", "technicianId", "statusId"], right: [] }], readOnly: ["statusId"] });
    const template = await db.requestTemplate.create({ data: { name: `${P}Assigned`, kind: "INCIDENT", requesterLayout: layout } });
    // The portal reads only the editable fields: the status is read-only, so a posted one is dropped.
    const { fields } = readRequesterFields(layout, (k) => ({ groupId, technicianId: techId, statusId: onHold.id })[k] ?? null);
    expect(fields).toEqual({ groupId, technicianId: techId });
    const r = await createRequest({ kind: "INCIDENT", templateId: template.id, subject: `${P}Printer`, requesterId: requester.id!, ...fields }, requester, { source: "portal", portalFields: requesterEditable(layout) });
    const saved = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } });
    expect(saved).toMatchObject({ groupId, technicianId: techId });
    expect(saved.status.systemKey).toBe("open");
  });

  it("refuses a completed status, a non-technician, a technician outside the group and an unknown id", async () => {
    const closed = await db.status.findFirstOrThrow({ where: { statusType: "COMPLETED" } });
    const layout = requesterLayoutOf({ sections: [{ title: "", left: ["statusId", "groupId", "technicianId", "priorityId"], right: [] }], readOnly: [] });
    const template = await db.requestTemplate.create({ data: { name: `${P}Open`, kind: "INCIDENT", requesterLayout: layout } });
    const raise = (fields: Record<string, unknown>) =>
      createRequest({ kind: "INCIDENT", templateId: template.id, subject: `${P}Printer`, requesterId: requester.id!, ...fields }, requester, { source: "portal", portalFields: requesterEditable(layout) });
    await expect(raise({ statusId: closed.id })).rejects.toMatchObject({ fieldErrors: { statusId: ["Choose an open status."] } });
    await expect(raise({ technicianId: requester.id })).rejects.toMatchObject({ fieldErrors: { technicianId: ["Choose one of the technicians."] } });
    await expect(raise({ groupId: otherGroupId, technicianId: techId })).rejects.toMatchObject({ fieldErrors: { technicianId: ["Choose a technician of the group."] } });
    await expect(raise({ priorityId: "not-a-priority" })).rejects.toMatchObject({ fieldErrors: { priorityId: ["Choose one of the choices."] } });
    // The same choices, made well, go through.
    const open = await db.status.findFirstOrThrow({ where: { systemKey: "open" } });
    const r = await raise({ statusId: open.id, groupId, technicianId: techId });
    expect(r).toMatchObject({ groupId, technicianId: techId, statusId: open.id });
  });

  it("offers the open statuses, groups and technicians only when the view shows them", async () => {
    const some = await loadRequesterOptions(["statusId", "groupId"]);
    expect(some.status.length).toBeGreaterThan(0);
    expect(some.status.every((s) => s.statusType !== "COMPLETED")).toBe(true);
    expect(some.group.map((g) => g.value)).toContain(groupId);
    expect(some.technician).toEqual([]);
    const none = await loadRequesterOptions(["subject"]);
    expect(none.status).toEqual([]);
    expect(none.group).toEqual([]);
    // A read-only field gets its default's entry only, so the full list never reaches the browser.
    const readOnly = await loadRequesterOptions(["groupId", "technicianId"], { editable: ["technicianId"], defaults: { groupId } });
    expect(readOnly.group.map((g) => g.value)).toEqual([groupId]);
    expect(readOnly.technician.length).toBeGreaterThan(0);
  });
});
