// Phase 100: task layouts. One default; a template's layout applies to tasks added from it;
// deleting a layout sends its templates back to the default; a form that hides a field keeps
// its value on save.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addTaskFromTemplate } from "@/lib/requests/checklists";
import { saveTask } from "@/lib/requests/service-extras";
import { createRequest, type Actor } from "@/lib/requests/service";
import { DEFAULT_TASK_LAYOUT, fieldsOf, parseTaskLayout } from "@/lib/tasks/layout";
import { defaultTaskLayout, deleteTaskLayout, saveTaskLayout, taskLayoutFor, TaskLayoutError } from "@/lib/tasks/layout-store";

const MARK = "@p100.int.test";
const P = "INTP100 ";
let actor: Actor;
let requestId = "";
let previousDefault: string | null = null;

async function cleanup() {
  await db.taskTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.taskLayout.deleteMany({ where: { name: { startsWith: P } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { requesterId: { in: users.map((u) => u.id) } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  previousDefault = (await db.taskLayout.findFirst({ where: { isDefault: true }, select: { id: true } }))?.id ?? null;
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P100 Tech", userType: "TECHNICIAN" } });
  actor = { id: t.id, name: t.name, type: "user" };
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P100 Requester" } });
  requestId = (await createRequest({ kind: "INCIDENT", subject: `${P}Printer`, requesterId: requester.id }, actor, { source: "console" })).id;
});

afterAll(async () => {
  await cleanup();
  if (previousDefault) await db.taskLayout.update({ where: { id: previousDefault }, data: { isDefault: true } });
  await db.$disconnect();
});

const compact = parseTaskLayout({ sections: [{ title: "Work", fields: ["priorityId", "dueAt"] }, { title: "Assign Group/Owner", fields: ["groupId", "ownerId"] }] })!;

describe("task layouts", () => {
  it("keep one default, and send templates of a deleted layout back to it", async () => {
    const a = await saveTaskLayout(null, { name: `${P}A`, isDefault: true }, DEFAULT_TASK_LAYOUT, actor.id!);
    const b = await saveTaskLayout(null, { name: `${P}Compact` }, compact, actor.id!);
    expect(a.isDefault).toBe(true);
    expect(b.isDefault).toBe(false);
    expect(fieldsOf(await defaultTaskLayout())).toEqual(fieldsOf(DEFAULT_TASK_LAYOUT));
    await expect(saveTaskLayout(null, { name: `${P}A` }, compact, actor.id!)).rejects.toThrow("A layout with that name exists.");
    await expect(deleteTaskLayout(a.id, actor.id!)).rejects.toThrow(TaskLayoutError);

    // A task added from the template records it and follows its layout.
    const template = await db.taskTemplate.create({ data: { name: `${P}Toner`, title: `${P}Swap the toner`, description: "Black cartridge", layoutId: b.id } });
    const task = await addTaskFromTemplate(requestId, template.id, actor);
    expect(task.templateId).toBe(template.id);
    expect(await taskLayoutFor(task)).toEqual(compact);
    expect(fieldsOf(await taskLayoutFor({ templateId: null }))).toEqual(fieldsOf(DEFAULT_TASK_LAYOUT));

    await deleteTaskLayout(b.id, actor.id!);
    expect((await db.taskTemplate.findUniqueOrThrow({ where: { id: template.id } })).layoutId).toBeNull();
    expect(fieldsOf(await taskLayoutFor(task))).toEqual(fieldsOf(DEFAULT_TASK_LAYOUT));

    // Making another layout the default takes it from the first.
    const c = await saveTaskLayout(null, { name: `${P}C`, isDefault: true }, compact, actor.id!);
    expect(c.isDefault).toBe(true);
    expect((await db.taskLayout.findUniqueOrThrow({ where: { id: a.id } })).isDefault).toBe(false);
    expect(await defaultTaskLayout()).toEqual(compact);
  });

  it("keep a field the form did not show when the task is saved", async () => {
    const task = await saveTask(requestId, null, { title: `${P}Check cables`, description: "Under the desk", ownerId: actor.id }, actor);
    // A form whose layout hides the description and owner sends only the rest.
    await saveTask(requestId, task.id, { title: `${P}Check all cables`, priorityId: null }, actor);
    const saved = await db.requestTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(saved).toMatchObject({ title: `${P}Check all cables`, description: "Under the desk", ownerId: actor.id });
  });
});
