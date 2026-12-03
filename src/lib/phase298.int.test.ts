// Phase 298: automation sets only values still switched on. A business rule's "Set technician", a
// category's default technician, a custom action's field update, task owner and approvers were set
// from what was stored, so requests and tasks went to people switched off since, and an approval
// waited on someone who could never decide.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { activeSettable, activeUserIds, isActiveTechnician } from "@/lib/automation/active-values";
import { runCustomActions } from "@/lib/automation/run";
import { db } from "@/lib/db";
import { createRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p298.int.test";
const P = "INTP298 ";
let requesterId: string;
let actor: Actor & { id: string };
let on: string;
let off: string;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.businessRule.deleteMany({ where: { name: { startsWith: P } } });
  await db.customAction.deleteMany({ where: { name: { startsWith: P } } });
  await db.taskTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.category.deleteMany({ where: { name: { startsWith: P } } });
  await db.priority.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P298 Requester" } })).id;
  const a = await db.user.create({ data: { email: `actor${MARK}`, name: "P298 Actor", userType: "TECHNICIAN" } });
  actor = { id: a.id, name: a.name, type: "user" };
  on = (await db.user.create({ data: { email: `on${MARK}`, name: "P298 On", userType: "TECHNICIAN" } })).id;
  off = (await db.user.create({ data: { email: `off${MARK}`, name: "P298 Off", userType: "TECHNICIAN", isActive: false } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const newRequest = (subject: string, extra: Record<string, unknown> = {}) =>
  createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId, ...extra } as never, actor, { source: "console" });

describe("values automation sets", () => {
  it("are kept when switched on, left out when switched off (a technician must be an active one)", async () => {
    const oldPriority = await db.priority.create({ data: { name: `${P}Old priority`, isActive: false, sortOrder: 9999 } });
    const result = await activeSettable(db, { technicianId: off, priorityId: oldPriority.id, groupId: null });
    expect(result.set).toEqual({ groupId: null });
    expect(result.skipped.sort()).toEqual(["priorityId", "technicianId"]);
    expect((await activeSettable(db, { technicianId: on })).set).toEqual({ technicianId: on });
    // A requester is not a technician, however active.
    expect((await activeSettable(db, { technicianId: requesterId })).skipped).toEqual(["technicianId"]);
    expect(await isActiveTechnician(db, on)).toBe(true);
    expect(await isActiveTechnician(db, off)).toBe(false);
    expect(await isActiveTechnician(db, null)).toBe(false);
    expect(await activeUserIds(db, [off, on, requesterId])).toEqual([on, requesterId]);
  });
});

describe("a business rule and a category default", () => {
  it("do not assign a request to a technician switched off", async () => {
    await db.businessRule.create({
      data: {
        name: `${P}assign`,
        onCreate: true,
        criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: `${P}rule` }] },
        actions: [{ type: "set", field: "technicianId", value: off }],
      },
    });
    const viaRule = await newRequest("rule printer");
    expect((await db.request.findUniqueOrThrow({ where: { id: viaRule.id } })).technicianId).not.toBe(off);

    const category = await db.category.create({ data: { name: `${P}Printers`, defaultTechnicianId: off } });
    const viaCategory = await newRequest("category printer", { categoryId: category.id });
    expect((await db.request.findUniqueOrThrow({ where: { id: viaCategory.id } })).technicianId).not.toBe(off);

    // Switched on, the same default applies.
    await db.category.update({ where: { id: category.id }, data: { defaultTechnicianId: on } });
    const onCategory = await newRequest("category printer again", { categoryId: category.id });
    expect((await db.request.findUniqueOrThrow({ where: { id: onCategory.id } })).technicianId).toBe(on);
  });
});

describe("custom actions", () => {
  it("leave out a technician, task owner or approvers switched off, and say so when nothing is left", async () => {
    const request = await newRequest("actions");
    const update = await db.customAction.create({ data: { name: `${P}assign`, kind: "FIELD_UPDATE", config: { set: [{ field: "technicianId", value: off }], override: true } } });
    const template = await db.taskTemplate.create({ data: { name: `${P}Check`, title: `${P}Check the printer` } });
    const task = await db.customAction.create({ data: { name: `${P}task`, kind: "TASK", config: { templateId: template.id, title: "", groupId: null, ownerId: off, dueInHours: null } } });
    const approval = await db.customAction.create({ data: { name: `${P}approve`, kind: "APPROVAL", config: { approverIds: [off], rule: "everyone" } } });

    const result = await runCustomActions([update.id, task.id, approval.id], request.id, actor, "test");
    expect(result.ran).toEqual([`${P}task`]);
    expect(result.failed).toEqual([
      { name: `${P}assign`, error: "Nothing set: Technician switched off since." },
      { name: `${P}approve`, error: "None of the approvers is active." },
    ]);
    expect((await db.request.findUniqueOrThrow({ where: { id: request.id } })).technicianId).not.toBe(off);
    const made = await db.requestTask.findFirstOrThrow({ where: { requestId: request.id, title: `${P}Check the printer` } });
    expect(made.ownerId).toBeNull();
    expect(await db.approvalStage.count({ where: { requestId: request.id } })).toBe(0);

    // With an active approver among them, the stage goes out to that one only.
    await db.customAction.update({ where: { id: approval.id }, data: { config: { approverIds: [off, on], rule: "everyone" } } });
    expect((await runCustomActions([approval.id], request.id, actor, "test")).ran).toEqual([`${P}approve`]);
    const approvals = await db.approval.findMany({ where: { stage: { requestId: request.id } }, select: { approverId: true } });
    expect(approvals.map((a) => a.approverId)).toEqual([on]);
  });
});
