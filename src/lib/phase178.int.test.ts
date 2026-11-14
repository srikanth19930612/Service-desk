// Phase 178: the project page's header: Close and Reopen through the project's rules, Previous
// and Next among the projects a person may see, and Add task from template.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { addMilestone } from "@/lib/projects/milestones";
import { ProjectError, projectNeighbours, saveProject, saveProjectRule, saveTask, setProjectClosed, type Actor } from "@/lib/projects/service";
import { addTasksFromTemplates, projectTaskTemplates } from "@/lib/projects/task-templates";

const MARK = "@p178.int.test";
const P = "INTP178 ";
let admin: Actor;
let bob: Actor;
const ids: Record<string, string> = {};
const numbers: Record<string, number> = {};

async function cleanup() {
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = projects.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { entityType: "Project", entityId: { in: pids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.taskTemplate.deleteMany({ where: { name: { startsWith: P } } });
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const all: Grant[] = [
  { module: "projects", action: "view", scope: "ALL" },
  { module: "projects", action: "edit", scope: "ALL" },
];
const as = (a: Actor, grants: Grant[] = all) => ({ id: a.id, name: a.name, grants, groupIds: [], siteIds: [] });

beforeAll(async () => {
  await cleanup();
  const mk = async (n: string): Promise<Actor> => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P178 ${n}`, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" };
  };
  admin = await mk("admin");
  bob = await mk("bob");
  for (const t of ["First", "Second", "Third"]) {
    const p = await saveProject(null, { title: `${P}${t}` }, admin);
    ids[t] = p.id;
    numbers[t] = p.number;
  }
  // Bob manages only the second and third (as owner); the first is not his.
  await db.project.update({ where: { id: ids.Second }, data: { ownerId: bob.id } });
  await db.project.update({ where: { id: ids.Third }, data: { ownerId: bob.id } });
  await db.taskTemplate.createMany({
    data: [
      { name: `${P}Backup`, title: "Back up the data", estimatedMinutes: 90, dueInHours: 48, modules: [] },
      { name: `${P}Badge`, title: "Make the badges", modules: ["PROJECT"] },
      { name: `${P}Request only`, title: "Not for projects", modules: ["REQUEST"] },
      { name: `${P}Switched off`, title: "Off", isActive: false },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("Close and Reopen", () => {
  it("close through the project's save: its closure rule, the actual end, the history", async () => {
    await saveProjectRule(ids.First, "preventOpenClosure", true, admin);
    await saveTask(ids.First, null, { title: `${P}Open task` }, admin);
    await expect(setProjectClosed(ids.First, true, admin)).rejects.toThrow(ProjectError);
    await db.projectTask.updateMany({ where: { projectId: ids.First }, data: { status: "COMPLETED", percent: 100 } });
    await setProjectClosed(ids.First, true, admin);
    const closed = await db.project.findUniqueOrThrow({ where: { id: ids.First }, include: { status: true } });
    expect(closed.status.systemKey).toBe("closed");
    expect(closed.actualEnd).not.toBeNull();
    expect(await db.auditLog.count({ where: { entityType: "Project", entityId: ids.First, action: "project.updated" } })).toBeGreaterThan(0);
  });

  it("reopen to the status projects start in", async () => {
    await setProjectClosed(ids.First, false, admin);
    expect((await db.project.findUniqueOrThrow({ where: { id: ids.First }, include: { status: true } })).status.systemKey).toBe("open");
  });
});

describe("Previous and Next", () => {
  it("go to the newer and the older project the person may see", async () => {
    expect(await projectNeighbours(as(admin), numbers.Second)).toMatchObject({ newer: ids.Third, older: ids.First });
    // Bob sees only his own: from the third, the older one he sees is the second, not the first.
    const own = as(bob, [{ module: "projects", action: "view", scope: "OWN" }]);
    const fromThird = await projectNeighbours(own, numbers.Third);
    expect(fromThird.older).toBe(ids.Second);
    const fromSecond = await projectNeighbours(own, numbers.Second);
    expect(fromSecond.older === ids.First).toBe(false);
  });
});

describe("Add task from template", () => {
  it("offers only the templates meant for projects", async () => {
    const names = (await projectTaskTemplates()).map((t) => t.name).filter((n) => n.startsWith(P));
    expect(names).toEqual([`${P}Backup`, `${P}Badge`]);
  });

  it("adds a task for each ticked template, under the milestone chosen", async () => {
    const m = await addMilestone(ids.Second, "Kick-off", null, admin);
    const templates = await db.taskTemplate.findMany({ where: { name: { startsWith: P } }, select: { id: true, name: true } });
    const id = (n: string) => templates.find((t) => t.name === `${P}${n}`)!.id;
    expect(await addTasksFromTemplates(as(admin), ids.Second, [], null, "Asia/Kolkata")).toEqual({ error: "Select at least one task template." });
    expect(await addTasksFromTemplates(as(admin), ids.Second, [id("Request only"), id("Switched off")], null, "Asia/Kolkata")).toEqual({ error: "Those task templates are no longer available." });
    expect(await addTasksFromTemplates(as(admin), ids.Second, [id("Backup"), id("Badge"), id("Request only")], m.id, "Asia/Kolkata")).toEqual({ added: 2 });
    const tasks = await db.projectTask.findMany({ where: { projectId: ids.Second }, orderBy: { sortOrder: "asc" }, select: { title: true, milestoneId: true, estimatedHours: true, dueDate: true } });
    expect(tasks.map((t) => t.title)).toEqual(["Back up the data", "Make the badges"]);
    expect(tasks.every((t) => t.milestoneId === m.id)).toBe(true);
    expect(tasks[0].estimatedHours).toBe(2);
    expect(tasks[0].dueDate).not.toBeNull();
    // A milestone of another project is refused.
    const other = await addMilestone(ids.Third, "Elsewhere", null, admin);
    expect(await addTasksFromTemplates(as(admin), ids.Second, [id("Badge")], other.id, "Asia/Kolkata")).toEqual({ error: "Choose one of the project's milestones." });
  });

  it("needs the right to add tasks", async () => {
    const viewOnly = as(bob, [{ module: "projects", action: "view", scope: "ALL" }]);
    expect(await addTasksFromTemplates(viewOnly, ids.First, ["x"], null, "UTC")).toEqual({ error: "You cannot add tasks to this project." });
  });
});
