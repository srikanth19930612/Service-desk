// Phase 112: copying a task layout, and project tasks following the task layout: a form that
// leaves a field out (the layout hides it) keeps that field's value on the task.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { saveProject, saveTask } from "@/lib/projects/service";
import { DEFAULT_TASK_LAYOUT, parseTaskLayout } from "@/lib/tasks/layout";
import { copyTaskLayout, TaskLayoutError } from "@/lib/tasks/layout-store";

const MARK = "@p112.int.test";
const P = "INTP112 ";
let actorId = "";
const actor = () => ({ id: actorId, name: "P112 Actor", type: "user" as const });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const layouts = await db.taskLayout.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...projects.map((p) => p.id), ...layouts.map((l) => l.id)] } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: projects.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.taskLayout.deleteMany({ where: { id: { in: layouts.map((l) => l.id) } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  actorId = (await db.user.create({ data: { email: `actor${MARK}`, name: "P112 Actor", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("copying a task layout", () => {
  it("copies the sections and comments as a new layout that is not the default", async () => {
    const sections = [{ title: "Work", fields: ["title", "priorityId"] }, { title: "", fields: ["description"] }];
    const source = await db.taskLayout.create({ data: { name: `${P}Source`, comments: "Field work", sections: { sections } } });

    const copy = await copyTaskLayout(source.id, "", actorId);
    expect(copy).toMatchObject({ name: `${P}Source copy`, comments: "Field work", isDefault: false });
    expect(parseTaskLayout(copy.sections)).toEqual(parseTaskLayout(source.sections));
    // A second unnamed copy is numbered; a chosen name is kept; a taken name is refused.
    expect((await copyTaskLayout(source.id, "", actorId)).name).toBe(`${P}Source copy 2`);
    expect((await copyTaskLayout(source.id, ` ${P}Named `, actorId)).name).toBe(`${P}Named`);
    await expect(copyTaskLayout(source.id, `${P}Named`, actorId)).rejects.toBeInstanceOf(TaskLayoutError);
    await expect(copyTaskLayout("nope", `${P}Lost`, actorId)).rejects.toBeInstanceOf(TaskLayoutError);
    // The standard arrangement can be copied too.
    const std = await copyTaskLayout("standard", `${P}Standard copy`, actorId);
    expect(parseTaskLayout(std.sections)).toEqual(DEFAULT_TASK_LAYOUT);
  });
});

describe("a project task saved from a form that follows a layout", () => {
  it("keeps the fields the form left out", async () => {
    const p = await saveProject(null, { title: `${P}Refit`, ownerId: actorId }, actor());
    const t = await saveTask(p.id, null, { title: `${P}Paint`, description: "Two coats", percent: 40, estimatedHours: 5, priorityId: null }, actor());
    // The layout hid everything but the title.
    await saveTask(p.id, t.id, { title: `${P}Paint walls` }, actor());
    const after = await db.projectTask.findUniqueOrThrow({ where: { id: t.id } });
    expect(after).toMatchObject({ title: `${P}Paint walls`, description: "Two coats", percent: 40, estimatedHours: 5, status: "IN_PROGRESS" });
    // A field on the form still changes, and clearing it clears it.
    await saveTask(p.id, t.id, { title: `${P}Paint walls`, description: null, percent: 100 }, actor());
    expect(await db.projectTask.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ description: null, percent: 100, estimatedHours: 5, status: "COMPLETED" });
    // A new task from a form without a progress field starts at 0.
    const t2 = await saveTask(p.id, null, { title: `${P}Prime` }, actor());
    expect(t2.percent).toBe(0);
  });
});
