// Phase 299: a maintenance schedule raises its request or change with only values still switched on
// (a technician who has left, a priority or change type no longer used are left out), and a
// duplicated request starts only with values still switched on. A task schedule still fails its run
// for an owner switched off (Phase 152).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deleteSchedule, generateNow, saveSchedule, type MaintenanceInput } from "@/lib/maintenance/service";
import { duplicateRequest } from "@/lib/requests/request-tools";
import { createRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p299.int.test";
const P = "INTP299 ";
let requesterId = "";
let techId = "";
let actor: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const schedules = await db.maintenanceSchedule.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const all = [...reqs, ...changes, ...schedules].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: all } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: all } }, { subject: { contains: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  for (const s of schedules) await deleteSchedule(s.id);
  await db.category.deleteMany({ where: { name: { startsWith: P } } });
  await db.priority.deleteMany({ where: { name: { startsWith: P } } });
  await db.changeType.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const base = (name: string, over: Partial<MaintenanceInput> = {}): MaintenanceInput => ({
  name: `${P}${name}`,
  kind: "REQUEST",
  subject: `${P}${name} run`,
  requesterId,
  startsAt: new Date(Date.now() + 86_400_000),
  recurrence: "DAILY",
  interval: 1,
  timeZone: "UTC",
  ...over,
});

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P299 Requester" } })).id;
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P299 Tech", userType: "TECHNICIAN" } })).id;
  const a = await db.user.create({ data: { email: `actor${MARK}`, name: "P299 Actor", userType: "TECHNICIAN" } });
  actor = { id: a.id, name: a.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a maintenance schedule's values switched off since", () => {
  it("are left out of the request and change it raises; a task's owner still fails the run", async () => {
    const leaver = await db.user.create({ data: { email: `leaver${MARK}`, name: "P299 Leaver", userType: "TECHNICIAN" } });
    const priority = await db.priority.create({ data: { name: `${P}Old priority`, sortOrder: 9999 } });
    const type = await db.changeType.create({ data: { name: `${P}Old type`, sortOrder: 9999 } });
    const req = await saveSchedule(null, base("Rotate logs", { technicianId: leaver.id, priorityId: priority.id }), techId);
    const chg = await saveSchedule(null, base("Patch servers", { kind: "CHANGE", technicianId: leaver.id, changeTypeId: type.id }), techId);
    const task = await saveSchedule(null, base("Check the UPS", { kind: "TASK", technicianId: leaver.id }), techId);
    await db.user.update({ where: { id: leaver.id }, data: { isActive: false } });
    await db.priority.update({ where: { id: priority.id }, data: { isActive: false } });
    await db.changeType.update({ where: { id: type.id }, data: { isActive: false } });

    await generateNow(req.id, techId);
    const raised = await db.request.findFirstOrThrow({ where: { subject: `${P}Rotate logs run` } });
    expect(raised.technicianId).not.toBe(leaver.id);
    expect(raised.priorityId).not.toBe(priority.id);

    await generateNow(chg.id, techId);
    const change = await db.change.findFirstOrThrow({ where: { title: `${P}Patch servers run` } });
    expect(change.ownerId).not.toBe(leaver.id);
    expect(change.changeTypeId).not.toBe(type.id);

    await expect(generateNow(task.id, techId)).rejects.toThrow();
    expect(await db.maintenanceRun.count({ where: { scheduleId: task.id, ok: false } })).toBe(1);
  });
});

describe("a duplicated request", () => {
  it("starts only with values still switched on", async () => {
    const category = await db.category.create({ data: { name: `${P}Printers` } });
    const original = await createRequest({ kind: "INCIDENT", subject: `${P}Printer jam`, requesterId, categoryId: category.id } as never, actor, { source: "console" });
    await db.category.update({ where: { id: category.id }, data: { isActive: false } });
    const copy = await duplicateRequest(original.id, actor);
    expect((await db.request.findUniqueOrThrow({ where: { id: copy.id } })).categoryId).toBeNull();
    // The original keeps its category.
    expect((await db.request.findUniqueOrThrow({ where: { id: original.id } })).categoryId).toBe(category.id);
  });
});
