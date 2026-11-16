// Phase 182: Close, Pick up, Assign owner, Assign milestone and Delete on the tasks selected on a
// project's Tasks tab, on real tasks, within each person's project role.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { addMilestone } from "@/lib/projects/milestones";
import { saveProject, saveProjectRule, saveTask, type Actor } from "@/lib/projects/service";
import { bulkProjectTasks } from "@/lib/projects/task-bulk";

const MARK = "@p182.int.test";
const P = "INTP182 ";
const who = {} as Record<"admin" | "lead" | "doer" | "otherDoer" | "watcher" | "outsider", Actor>;
let projectId = "";
let otherProjectId = "";
const ms = {} as Record<"racks" | "servers" | "elsewhere", string>;
const task = {} as Record<"fitRacks" | "labelRacks" | "cable" | "label" | "handOver" | "foreign", string>;

async function cleanup() {
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = projects.map((p) => p.id);
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const own: Grant[] = [
  { module: "projects", action: "view", scope: "OWN" },
  { module: "projects", action: "edit", scope: "OWN" },
];
const all: Grant[] = [
  { module: "projects", action: "view", scope: "ALL" },
  { module: "projects", action: "edit", scope: "ALL" },
  { module: "projects", action: "delete", scope: "ALL" },
];
const as = (a: Actor, grants: Grant[] = own): CurrentUser => ({ id: a.id, name: a.name, email: `${a.id}${MARK}`, userType: "TECHNICIAN", siteId: null, grants, groupIds: [], siteIds: [] });
const ops = (o: Partial<Record<"view" | "add" | "edit" | "delete" | "full", boolean>>) => ({ view: false, add: false, edit: false, delete: false, full: false, ...o });
const row = (id: string) => db.projectTask.findUniqueOrThrow({ where: { id }, select: { status: true, percent: true, ownerId: true, milestoneId: true } });

beforeAll(async () => {
  await cleanup();
  for (const n of ["admin", "lead", "doer", "otherDoer", "watcher", "outsider"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P182 ${n}`, userType: "TECHNICIAN" } });
    who[n] = { id: u.id, name: u.name, type: "user" };
  }
  projectId = (await saveProject(null, { title: `${P}Data centre move`, ownerId: who.admin.id }, who.admin)).id;
  otherProjectId = (await saveProject(null, { title: `${P}Elsewhere`, ownerId: who.admin.id }, who.admin)).id;
  const role = (name: string, visibility: "PROJECTS" | "MILESTONES" | "TASKS", tasks: Parameters<typeof ops>[0]) =>
    db.projectRole.create({ data: { name: `${P}${name}`, visibility, permissions: { projects: ops({ view: true }), milestones: ops({ view: true }), tasks: ops(tasks) } } });
  const lead = await role("Milestone lead", "MILESTONES", { view: true, edit: true });
  const doer = await role("Doer", "TASKS", { view: true, edit: true });
  const watcher = await role("Watcher", "PROJECTS", { view: true });
  await db.projectMember.createMany({
    data: [
      { projectId, userId: who.lead.id, roleId: lead.id },
      { projectId, userId: who.doer.id, roleId: doer.id },
      { projectId, userId: who.otherDoer.id, roleId: doer.id },
      { projectId, userId: who.watcher.id, roleId: watcher.id },
    ],
  });
  ms.racks = (await addMilestone(projectId, "Racks", null, who.admin, who.lead.id)).id;
  ms.servers = (await addMilestone(projectId, "Servers", null, who.admin)).id;
  ms.elsewhere = (await addMilestone(otherProjectId, "Elsewhere", null, who.admin)).id;
  const add = async (key: keyof typeof task, title: string, input: { milestoneId?: string; ownerId?: string }, pid = projectId) => (task[key] = (await saveTask(pid, null, { title, ...input }, who.admin)).id);
  await add("fitRacks", "Fit racks", { milestoneId: ms.racks });
  await add("labelRacks", "Label racks", { milestoneId: ms.racks });
  await add("cable", "Cable servers", { milestoneId: ms.servers, ownerId: who.doer.id });
  await add("label", "Label servers", { milestoneId: ms.servers, ownerId: who.otherDoer.id });
  await add("handOver", "Hand over", { ownerId: who.admin.id });
  await add("foreign", "Someone else's", {}, otherProjectId);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the bulk actions on the selected tasks", () => {
  it("need a selection and the project role's task edit (or delete) right", async () => {
    expect(await bulkProjectTasks(as(who.admin, all), projectId, [], "close", null)).toEqual({ error: "Select at least one task." });
    expect(await bulkProjectTasks(as(who.watcher), projectId, [task.handOver], "close", null)).toEqual({ error: "You cannot change these tasks." });
    expect(await bulkProjectTasks(as(who.doer), projectId, [task.cable], "delete", null)).toEqual({ error: "You cannot delete these tasks." });
    expect(await bulkProjectTasks(as(who.outsider), projectId, [task.handOver], "close", null)).toEqual({ error: "You cannot change these tasks." });
    expect(await bulkProjectTasks(as(who.admin, all), projectId, [task.handOver], "owner", null)).toEqual({ error: "Choose the new owner." });
  });

  it("close the tasks, through each task's own save, and leave out other projects' tasks", async () => {
    expect(await bulkProjectTasks(as(who.admin, all), projectId, [task.handOver, task.labelRacks, task.foreign, "no-such-task"], "close", null)).toEqual({ ok: true, message: "2 task(s) closed. 2 could not be closed." });
    expect(await row(task.handOver)).toMatchObject({ status: "COMPLETED", percent: 100 });
    expect((await row(task.foreign)).status).not.toBe("COMPLETED");
    // Already closed: nothing to do, and nothing counted.
    expect(await bulkProjectTasks(as(who.admin, all), projectId, [task.handOver], "close", null)).toEqual({ ok: true, message: "The selected tasks are already closed." });
  });

  it("let a member pick up the tasks they see, and nobody else", async () => {
    // The lead sees their milestone's tasks; the doer only their own.
    expect(await bulkProjectTasks(as(who.lead), projectId, [task.fitRacks], "pickup", null)).toEqual({ ok: true, message: "1 task(s) picked up." });
    expect((await row(task.fitRacks)).ownerId).toBe(who.lead.id);
    expect(await bulkProjectTasks(as(who.doer), projectId, [task.label], "pickup", null)).toEqual({ error: "0 task(s) picked up. 1 could not be picked up." });
    expect((await row(task.label)).ownerId).toBe(who.otherDoer.id);
    expect(await bulkProjectTasks(as(who.outsider, all), projectId, [task.label], "pickup", null)).toEqual({ error: "Only active members of the project can pick up its tasks." });
  });

  it("assign an owner from the project's members, and never hand a doer's task away", async () => {
    expect(await bulkProjectTasks(as(who.admin, all), projectId, [task.cable, task.label], "owner", who.outsider.id)).toEqual({ error: "0 task(s) assigned. 2 could not be assigned: Choose an active member of the project." });
    expect(await bulkProjectTasks(as(who.doer), projectId, [task.cable], "owner", who.otherDoer.id)).toEqual({ error: "0 task(s) assigned. 1 could not be assigned: You cannot hand this task to someone else." });
    expect((await row(task.cable)).ownerId).toBe(who.doer.id);
    expect(await bulkProjectTasks(as(who.admin, all), projectId, [task.label], "owner", who.doer.id)).toEqual({ ok: true, message: "1 task(s) assigned." });
    expect((await row(task.label)).ownerId).toBe(who.doer.id);
    expect(await bulkProjectTasks(as(who.admin, all), projectId, [task.label], "owner", "none")).toEqual({ ok: true, message: "1 task(s) assigned." });
    expect((await row(task.label)).ownerId).toBeNull();
  });

  it("move the tasks to one of the project's milestones, or out of any", async () => {
    expect(await bulkProjectTasks(as(who.admin, all), projectId, [task.label], "milestone", ms.racks)).toEqual({ ok: true, message: "1 task(s) moved." });
    expect((await row(task.label)).milestoneId).toBe(ms.racks);
    expect(await bulkProjectTasks(as(who.admin, all), projectId, [task.label], "milestone", "none")).toEqual({ ok: true, message: "1 task(s) moved." });
    expect((await row(task.label)).milestoneId).toBeNull();
    expect(await bulkProjectTasks(as(who.admin, all), projectId, [task.label], "milestone", ms.elsewhere)).toEqual({ error: "0 task(s) moved. 1 could not be moved: Choose a milestone of this project." });
    // The lead keeps a task they do not own under their own milestones.
    await bulkProjectTasks(as(who.admin, all), projectId, [task.label], "milestone", ms.racks);
    expect(await bulkProjectTasks(as(who.lead), projectId, [task.label], "milestone", ms.servers)).toEqual({ error: "0 task(s) moved. 1 could not be moved: Choose a milestone of this project." });
    expect(await bulkProjectTasks(as(who.lead), projectId, [task.label], "milestone", "none")).toEqual({ error: "0 task(s) moved. 1 could not be moved: You cannot move this task out of your milestones." });
    expect((await row(task.label)).milestoneId).toBe(ms.racks);
  });

  it("report why the project's rules refused a task", async () => {
    // Restrict completed: the closed task keeps its milestone.
    await saveProjectRule(projectId, "restrictCompleted", true, who.admin);
    const result = await bulkProjectTasks(as(who.admin, all), projectId, [task.handOver, task.label], "milestone", ms.servers);
    expect(result.ok).toBe(true);
    expect(result.message).toMatch(/^1 task\(s\) moved\. 1 could not be moved: This task is complete/);
    expect((await row(task.handOver)).milestoneId).toBeNull();
    await saveProjectRule(projectId, "restrictCompleted", false, who.admin);
  });

  it("delete the tasks for people with the delete right", async () => {
    expect(await bulkProjectTasks(as(who.admin, all), projectId, [task.label, task.foreign], "delete", null)).toEqual({ ok: true, message: "1 task(s) deleted. 1 could not be deleted." });
    expect(await db.projectTask.count({ where: { id: task.label } })).toBe(0);
    expect(await db.projectTask.count({ where: { id: task.foreign } })).toBe(1);
  });
});
