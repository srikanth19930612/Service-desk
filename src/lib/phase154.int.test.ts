// Phase 154: a yearly maintenance frequency, and the tasks a request maintenance adds to each
// request it raises (the record's Tasks tab): checked, ordered, copied from a task template,
// added in order with their due time, and dropped when the schedule stops raising requests.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  addMaintenanceTaskFromTemplate,
  deleteMaintenanceTask,
  deleteSchedule,
  generateNow,
  MAX_MAINTENANCE_TASKS,
  moveMaintenanceTask,
  nextRunAfter,
  saveMaintenanceTask,
  saveSchedule,
  type MaintenanceInput,
} from "@/lib/maintenance/service";

const MARK = "@p154.int.test";
const P = "INTP154 ";
let requesterId = "";
let techId = "";
let otherTechId = "";
let groupId = "";
let templateId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  const schedules = await db.maintenanceSchedule.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const all = [...reqs, ...schedules].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: all } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: all } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  for (const s of schedules) await deleteSchedule(s.id);
  await db.taskTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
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
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P154 Requester" } })).id;
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P154 Tech", userType: "TECHNICIAN" } })).id;
  otherTechId = (await db.user.create({ data: { email: `other${MARK}`, name: "P154 Other", userType: "TECHNICIAN" } })).id;
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Group`, members: { create: [{ userId: techId }] } } })).id;
  templateId = (await db.taskTemplate.create({ data: { name: `${P}Template`, title: `${P}Check the logs`, description: "From the template", groupId, dueInHours: 48, estimatedMinutes: 30 } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("yearly maintenance", () => {
  it("saves a yearly schedule whose next run is a year after the first", async () => {
    // Runs keep the first run's hour and minute.
    const startsAt = new Date(Math.floor((Date.now() + 2 * 86_400_000) / 60_000) * 60_000);
    const s = await saveSchedule(null, base("Licences", { recurrence: "YEARLY", startsAt }), techId);
    expect(s.recurrence).toBe("YEARLY");
    expect(s.nextRunAt?.toISOString()).toBe(startsAt.toISOString());
    const next = nextRunAfter({ ...s, until: null }, startsAt)!;
    const expected = new Date(startsAt);
    expected.setUTCFullYear(expected.getUTCFullYear() + 1);
    expect(next.toISOString()).toBe(expected.toISOString());
  });

  it("finds the next run of a schedule ten years apart, and refuses more", async () => {
    const startsAt = new Date("2027-06-01T10:00:00Z");
    expect(nextRunAfter({ startsAt, recurrence: "YEARLY", interval: 10, weekdays: [], until: null, timeZone: "UTC" }, startsAt)?.toISOString()).toBe("2037-06-01T10:00:00.000Z");
    await expect(saveSchedule(null, base("Too far", { recurrence: "YEARLY", interval: 11 }), techId)).rejects.toMatchObject({ fieldErrors: { interval: [expect.stringContaining("10 years")] } });
  });
});

describe("tasks of a request maintenance", () => {
  it("checks the owner and the references", async () => {
    const s = await saveSchedule(null, base("Checked"), techId);
    await expect(saveMaintenanceTask(s.id, null, { title: "" }, techId)).rejects.toMatchObject({ fieldErrors: { title: expect.any(Array) } });
    await expect(saveMaintenanceTask(s.id, null, { title: "x", ownerId: requesterId }, techId)).rejects.toMatchObject({ fieldErrors: { ownerId: ["Choose an active technician."] } });
    await expect(saveMaintenanceTask(s.id, null, { title: "x", ownerId: otherTechId, groupId }, techId)).rejects.toMatchObject({ fieldErrors: { ownerId: expect.any(Array) } });
    await expect(saveMaintenanceTask(s.id, null, { title: "x", priorityId: "nope" }, techId)).rejects.toMatchObject({ fieldErrors: { priorityId: ["Choose a priority."] } });
    await expect(saveMaintenanceTask(s.id, null, { title: "x", dueInHours: "-1" }, techId)).rejects.toMatchObject({ fieldErrors: { dueInHours: expect.any(Array) } });
    const ok = await saveMaintenanceTask(s.id, null, { title: "x", ownerId: techId, groupId }, techId);
    expect(ok.ownerId).toBe(techId);
  });

  it("adds the tasks to each request raised, in order, due the set hours after the run", async () => {
    const s = await saveSchedule(null, base("Server check"), techId);
    const first = await saveMaintenanceTask(s.id, null, { title: `${P}Back up`, ownerId: techId, groupId, dueInHours: "4", estimatedMinutes: "60" }, techId);
    const fromTemplate = await addMaintenanceTaskFromTemplate(s.id, templateId, techId);
    expect(fromTemplate).toMatchObject({ title: `${P}Check the logs`, groupId, dueInHours: 48, estimatedMinutes: 30, templateId });
    const third = await saveMaintenanceTask(s.id, null, { title: `${P}Restart` }, techId);
    // Restart moves to the top.
    await moveMaintenanceTask(s.id, third.id, "up");
    await moveMaintenanceTask(s.id, third.id, "up");
    await moveMaintenanceTask(s.id, third.id, "up"); // already first: nothing changes
    const order = await db.maintenanceTask.findMany({ where: { scheduleId: s.id }, orderBy: { sortOrder: "asc" }, select: { id: true } });
    expect(order.map((t) => t.id)).toEqual([third.id, first.id, fromTemplate.id]);

    const now = new Date();
    const label = await generateNow(s.id, techId, now);
    const number = Number(label.replace(/\D/g, ""));
    const request = await db.request.findFirstOrThrow({ where: { number }, include: { tasks: { orderBy: { createdAt: "asc" } } } });
    expect(request.tasks.map((t) => t.title)).toEqual([`${P}Restart`, `${P}Back up`, `${P}Check the logs`]);
    const backUp = request.tasks[1];
    expect(backUp).toMatchObject({ ownerId: techId, groupId, estimatedMinutes: 60 });
    expect(backUp.dueAt?.getTime()).toBe(now.getTime() + 4 * 3_600_000);
    expect(request.tasks[2].templateId).toBe(templateId);
    expect(request.tasks[0].dueAt).toBeNull();
  });

  it("leaves out an owner no longer active, and the request stands", async () => {
    const s = await saveSchedule(null, base("Owner gone"), techId);
    const gone = await db.user.create({ data: { email: `gone${MARK}`, name: "P154 Gone", userType: "TECHNICIAN" } });
    await saveMaintenanceTask(s.id, null, { title: `${P}Orphan`, ownerId: gone.id }, techId);
    await db.user.update({ where: { id: gone.id }, data: { isActive: false } });
    const label = await generateNow(s.id, techId);
    const request = await db.request.findFirstOrThrow({ where: { number: Number(label.replace(/\D/g, "")) }, include: { tasks: true } });
    expect(request.tasks).toHaveLength(1);
    expect(request.tasks[0].ownerId).toBeNull();
    const run = await db.maintenanceRun.findFirstOrThrow({ where: { scheduleId: s.id } });
    expect(run.ok).toBe(true);
  });

  it("keeps tasks to request maintenance, drops them when the kind changes, and caps their number", async () => {
    const s = await saveSchedule(null, base("Moves"), techId);
    const t = await saveMaintenanceTask(s.id, null, { title: `${P}Gone soon` }, techId);
    await saveSchedule(s.id, base("Moves", { kind: "CHANGE" }), techId);
    expect(await db.maintenanceTask.count({ where: { scheduleId: s.id } })).toBe(0);
    await expect(saveMaintenanceTask(s.id, null, { title: "x" }, techId)).rejects.toThrow(/Only request maintenance/);
    await expect(saveMaintenanceTask(s.id, t.id, { title: "x" }, techId)).rejects.toThrow();

    const full = await saveSchedule(null, base("Full"), techId);
    await db.maintenanceTask.createMany({ data: Array.from({ length: MAX_MAINTENANCE_TASKS }, (_, i) => ({ scheduleId: full.id, title: `t${i}`, sortOrder: i })) });
    await expect(saveMaintenanceTask(full.id, null, { title: "one more" }, techId)).rejects.toThrow(/at most/);
    const one = await db.maintenanceTask.findFirstOrThrow({ where: { scheduleId: full.id } });
    await deleteMaintenanceTask(full.id, one.id, techId);
    expect(await db.maintenanceTask.count({ where: { scheduleId: full.id } })).toBe(MAX_MAINTENANCE_TASKS - 1);
    const history = await db.auditLog.findMany({ where: { entityId: full.id, action: "maintenance.task_deleted" } });
    expect(history).toHaveLength(1);
  });
});
