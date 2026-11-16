// Phase 187: a task's page as the reference has it. A project task added from a task template
// remembers it (copies too; deleting the template only clears it), and a task's Task order is its
// place among its record's tasks: a request's, a change's of the same stage, a project's.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { copyProject } from "@/lib/copy-records";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { saveProject, saveTask as saveProjectTask } from "@/lib/projects/service";
import { addTasksFromTemplates } from "@/lib/projects/task-templates";
import { saveTask as saveRequestTask } from "@/lib/requests/service-extras";
import { createRequest } from "@/lib/requests/service";
import { taskContext } from "@/lib/tasks/context";
import { moveTask, taskPosition } from "@/lib/tasks/order";

const MARK = "@p187.int.test";
const P = "INTP187 ";
const ALL: Grant[] = ["requests", "changes", "projects"].flatMap((module) => (["view", "edit", "create", "delete"] as const).map((action) => ({ module, action, scope: "ALL" as const })));
let me = { id: "", name: "P187 admin", email: `admin${MARK}` };
let requester = "";
const actor = () => ({ id: me.id, name: me.name, type: "user" as const });
const user = () => ({ id: me.id, email: me.email, name: me.name, userType: "TECHNICIAN" as const, siteId: null, siteIds: [], groupIds: [], grants: ALL });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...reqs, ...changes, ...projects].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.taskTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  me = { ...me, id: (await db.user.create({ data: { email: me.email, name: me.name, userType: "TECHNICIAN" } })).id };
  requester = (await db.user.create({ data: { email: `requester${MARK}`, name: "P187 requester", userType: "REQUESTER" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a project task's task template", () => {
  it("is remembered when the task is added from it, carried by a copy, and cleared when the template goes", async () => {
    const tpl = await db.taskTemplate.create({ data: { name: `${P}Backup`, title: `${P}Back up the data`, modules: ["PROJECT"] } });
    const p = await saveProject(null, { title: `${P}Data centre move`, ownerId: me.id }, actor());
    expect(await addTasksFromTemplates({ ...user() }, p.id, [tpl.id], null, "Asia/Kolkata")).toEqual({ added: 1 });
    const t = await db.projectTask.findFirstOrThrow({ where: { projectId: p.id }, select: { id: true, templateId: true } });
    expect(t.templateId).toBe(tpl.id);
    // A task added by hand has none, and no form can give one.
    const own = await saveProjectTask(p.id, null, { title: `${P}By hand`, templateId: tpl.id } as never, actor());
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: own.id } })).templateId).toBeNull();
    // The task page reads the template's name.
    const ctx = await taskContext(user(), "project", t.id);
    expect((ctx?.row as { template: { name: string } | null }).template?.name).toBe(`${P}Backup`);

    const copy = await copyProject(p.id, actor(), { title: `${P}Copy`, withPlan: true });
    expect((await db.projectTask.findMany({ where: { projectId: copy.id }, orderBy: { sortOrder: "asc" }, select: { templateId: true } })).map((x) => x.templateId)).toEqual([tpl.id, null]);

    await db.taskTemplate.delete({ where: { id: tpl.id } });
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: t.id } })).templateId).toBeNull();
    expect(await db.projectTask.count({ where: { projectId: { in: [p.id, copy.id] } } })).toBe(4);
    // A template deleted while its tasks are being added: the task is still added, naming none.
    const late = await saveProjectTask(p.id, null, { title: `${P}Late` }, actor(), { templateId: tpl.id });
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: late.id } })).templateId).toBeNull();
  });
});

describe("a task's Task order", () => {
  it("is its place among the request's tasks, after a move too", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Printer`, requesterId: requester }, actor(), { source: "console" });
    const tasks = [];
    for (const n of ["A", "B", "C"]) tasks.push(await saveRequestTask(r.id, null, { title: `${P}${n}` }, actor()));
    const at = async (id: string) => (await taskPosition("request", { id, requestId: r.id }))?.position;
    expect([await at(tasks[0].id), await at(tasks[1].id), await at(tasks[2].id)]).toEqual([1, 2, 3]);
    await moveTask("request", r.id, tasks[2].id, "up");
    expect([await at(tasks[0].id), await at(tasks[1].id), await at(tasks[2].id)]).toEqual([1, 3, 2]);
    expect(await taskPosition("request", { id: "gone", requestId: r.id })).toBeNull();
    expect(await taskPosition("request", { id: tasks[1].id, requestId: r.id })).toEqual({ position: 3, of: 3 });
  });

  it("counts only the change's tasks of the same stage", async () => {
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Upgrade`, workflowId: standard }, actor(), { canChooseWorkflow: true });
    const add = (title: string, stage: string | null, sortOrder: number) => db.workTask.create({ data: { changeId: change.id, title: `${P}${title}`, stage, sortOrder } });
    await add("Plan 1", "planning", 0);
    await add("Plan 2", "planning", 1);
    const build = await add("Build", "implementation", 0);
    const loose = await add("Loose", null, 5);
    expect(await taskPosition("work", { id: build.id, changeId: change.id, stage: "implementation" })).toEqual({ position: 1, of: 1 });
    expect(await taskPosition("work", { id: loose.id, changeId: change.id, stage: null })).toEqual({ position: 1, of: 1 });
  });

  it("follows a project's task order, ties by when they were added", async () => {
    const p = await saveProject(null, { title: `${P}Office move`, ownerId: me.id }, actor());
    const one = await saveProjectTask(p.id, null, { title: `${P}One` }, actor());
    const two = await saveProjectTask(p.id, null, { title: `${P}Two` }, actor());
    const three = await saveProjectTask(p.id, null, { title: `${P}Three` }, actor());
    await db.projectTask.update({ where: { id: three.id }, data: { sortOrder: 0 } });
    const at = async (id: string) => (await taskPosition("project", { id, projectId: p.id }))?.position;
    expect([await at(one.id), await at(three.id), await at(two.id)]).toEqual([1, 2, 3]);
  });
});
