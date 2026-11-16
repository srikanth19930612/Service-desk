// Phase 181: files on each of a project's milestones and tasks: who may download, attach and
// remove them by their project role (and what that role lets them see), the history, and the
// stored files going with a deleted milestone or task.
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { addMilestone, deleteMilestone, deleteMilestoneForGood } from "@/lib/projects/milestones";
import { deleteTask, saveProject, saveTask, trashProject, type Actor } from "@/lib/projects/service";
import { attachmentOwner, attachToRecord, recordAttachmentAccess, recordAttachments, recordPath, removeRecordAttachment } from "@/lib/record-attachments";
import { removeFiles, storagePath } from "@/lib/storage";

const MARK = "@p181.int.test";
const P = "INTP181 ";
const people = {} as Record<"admin" | "lead" | "doer" | "otherDoer" | "coordinator" | "outsider", Actor>;
let projectId = "";
const ms = {} as Record<"racks" | "servers", string>;
const task = {} as Record<"fitRacks" | "cableServers" | "labelServers", string>;

async function cleanup() {
  const files = await db.attachment.findMany({ where: { fileName: { startsWith: "intp181" } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
  await removeFiles(files);
  await db.attachment.deleteMany({ where: { fileName: { startsWith: "intp181" } } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = projects.map((p) => p.id);
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

// Project members whose own module rights are their own projects: their project role decides.
const own: Grant[] = [
  { module: "projects", action: "view", scope: "OWN" },
  { module: "projects", action: "edit", scope: "OWN" },
];
const all: Grant[] = [
  { module: "projects", action: "view", scope: "ALL" },
  { module: "projects", action: "edit", scope: "ALL" },
  { module: "projects", action: "delete", scope: "ALL" },
];
const as = (a: Actor, grants: Grant[] = own, userType = "TECHNICIAN") => ({ id: a.id, name: a.name, userType, grants, groupIds: [], siteIds: [] });
const file = (name: string) => new File(["hello"], name, { type: "text/plain" });
const ops = (o: Partial<Record<"view" | "add" | "edit" | "delete" | "full", boolean>>) => ({ view: false, add: false, edit: false, delete: false, full: false, ...o });

beforeAll(async () => {
  await cleanup();
  for (const n of ["admin", "lead", "doer", "otherDoer", "coordinator", "outsider"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P181 ${n}`, userType: "TECHNICIAN" } });
    people[n] = { id: u.id, name: u.name, type: "user" };
  }
  projectId = (await saveProject(null, { title: `${P}Data centre move`, ownerId: people.admin.id }, people.admin)).id;
  // A milestone lead: their own milestones and the tasks under them, milestones editable.
  const leadRole = await db.projectRole.create({ data: { name: `${P}Milestone lead`, visibility: "MILESTONES", permissions: { projects: ops({ view: true }), milestones: ops({ view: true, edit: true }), tasks: ops({ view: true }) } } });
  // A doer: their own tasks, editable.
  const doerRole = await db.projectRole.create({ data: { name: `${P}Doer`, visibility: "TASKS", permissions: { projects: ops({ view: true }), milestones: ops({ view: true }), tasks: ops({ view: true, edit: true }) } } });
  // A coordinator: the whole project, which they may edit, but no task edit right.
  const coordinatorRole = await db.projectRole.create({ data: { name: `${P}Coordinator`, visibility: "PROJECTS", permissions: { projects: ops({ view: true, edit: true }), milestones: ops({ view: true }), tasks: ops({ view: true }) } } });
  await db.projectMember.createMany({
    data: [
      { projectId, userId: people.lead.id, roleId: leadRole.id },
      { projectId, userId: people.doer.id, roleId: doerRole.id },
      { projectId, userId: people.otherDoer.id, roleId: doerRole.id },
      { projectId, userId: people.coordinator.id, roleId: coordinatorRole.id },
    ],
  });
  ms.racks = (await addMilestone(projectId, "Racks", null, people.admin, people.lead.id)).id;
  ms.servers = (await addMilestone(projectId, "Servers", null, people.admin)).id;
  task.fitRacks = (await saveTask(projectId, null, { title: "Fit racks", milestoneId: ms.racks }, people.admin)).id;
  task.cableServers = (await saveTask(projectId, null, { title: "Cable servers", milestoneId: ms.servers, ownerId: people.doer.id }, people.admin)).id;
  task.labelServers = (await saveTask(projectId, null, { title: "Label servers", milestoneId: ms.servers, ownerId: people.otherDoer.id }, people.admin)).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("whose file it is", () => {
  const none = { requestId: null, commentId: null, solutionId: null, problemId: null, changeId: null, releaseId: null, projectId: null, milestoneId: null, projectTaskId: null, requestTaskId: null, workTaskId: null };
  it("is one milestone's or one task's, never the project's as well", () => {
    expect(attachmentOwner({ ...none, milestoneId: "m1" })).toEqual({ kind: "milestone", id: "m1" });
    expect(attachmentOwner({ ...none, projectTaskId: "t1" })).toEqual({ kind: "task", id: "t1" });
    // Two owners: neither one's permission covers it.
    expect(attachmentOwner({ ...none, milestoneId: "m1", projectId: "p1" })).toBeNull();
    expect(attachmentOwner({ ...none, projectTaskId: "t1", milestoneId: "m1" })).toBeNull();
  });
});

describe("files on a milestone and on a task", () => {
  it("are attached on their own, with the history on the milestone's or task's page", async () => {
    const admin = as(people.admin, all);
    expect(await attachToRecord(admin, "milestone", ms.racks, [file("intp181-rack-plan.txt")])).toEqual({ ok: true, count: 1 });
    expect(await attachToRecord(admin, "milestone", ms.servers, [file("intp181-server-list.txt")])).toEqual({ ok: true, count: 1 });
    for (const [key, name] of [["fitRacks", "intp181-rack-photo.txt"], ["cableServers", "intp181-cabling.txt"], ["labelServers", "intp181-labels.txt"]] as const) {
      expect(await attachToRecord(admin, "task", task[key], [file(name)])).toEqual({ ok: true, count: 1 });
    }
    expect((await recordAttachments("milestone", ms.racks)).map((f) => f.fileName)).toEqual(["intp181-rack-plan.txt"]);
    expect((await recordAttachments("task", task.cableServers)).map((f) => f.fileName)).toEqual(["intp181-cabling.txt"]);
    // The project's own panel shows none of them.
    expect(await recordAttachments("project", projectId)).toEqual([]);
    expect(await db.auditLog.count({ where: { entityType: "ProjectMilestone", entityId: ms.racks, action: "attachment.added" } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityType: "Task", entityId: task.cableServers, action: "attachment.added" } })).toBe(1);
    expect(await recordPath("milestone", ms.racks)).toBe(`/projects/${projectId}/milestones/${ms.racks}`);
    expect(await recordPath("task", task.cableServers)).toBe(`/tasks/project/${task.cableServers}`);
  });

  it("are reached as the milestone or task is: by the project role and what it shows", async () => {
    const access = (who: keyof typeof people, kind: "milestone" | "task", id: string) => recordAttachmentAccess(as(people[who]), { kind, id });
    // The milestone lead edits their own milestone's files and reads its tasks' files; nothing else.
    expect(await access("lead", "milestone", ms.racks)).toBe("edit");
    expect(await access("lead", "task", task.fitRacks)).toBe("view");
    expect(await access("lead", "milestone", ms.servers)).toBeNull();
    expect(await access("lead", "task", task.cableServers)).toBeNull();
    // A doer edits their own task's files only; milestones they may read.
    expect(await access("doer", "task", task.cableServers)).toBe("edit");
    expect(await access("doer", "task", task.labelServers)).toBeNull();
    expect(await access("doer", "task", task.fitRacks)).toBeNull();
    expect(await access("doer", "milestone", ms.servers)).toBe("view");
    // Editing the project is not editing its tasks.
    expect(await access("coordinator", "task", task.cableServers)).toBe("view");
    expect(await attachToRecord(as(people.coordinator), "project", projectId, [file("intp181-project-brief.txt")])).toEqual({ ok: true, count: 1 });
    expect(await attachToRecord(as(people.coordinator), "task", task.cableServers, [file("intp181-x.txt")])).toEqual({ error: "You cannot attach files to this record." });
    expect(await attachToRecord(as(people.coordinator), "milestone", ms.servers, [file("intp181-x.txt")])).toEqual({ error: "You cannot attach files to this record." });
    // Not on the project, or a requester whatever their grants: nothing.
    expect(await access("outsider", "milestone", ms.racks)).toBeNull();
    expect(await access("outsider", "task", task.fitRacks)).toBeNull();
    expect(await recordAttachmentAccess(as(people.admin, all, "REQUESTER"), { kind: "task", id: task.fitRacks })).toBeNull();
    // A milestone or task that is gone: nothing.
    expect(await recordAttachmentAccess(as(people.admin, all), { kind: "task", id: "no-such-task" })).toBeNull();
  });

  it("are removed only by people who may edit that milestone or task", async () => {
    const [others] = await recordAttachments("task", task.labelServers);
    expect(await removeRecordAttachment(as(people.doer), others.id)).toEqual({ error: "You cannot remove this file." });
    const [mine] = await recordAttachments("task", task.cableServers);
    const row = await db.attachment.findUniqueOrThrow({ where: { id: mine.id } });
    expect(await removeRecordAttachment(as(people.doer), mine.id)).toEqual({ ok: true, kind: "task", id: task.cableServers });
    expect(existsSync(storagePath(row.storageKey))).toBe(false);
    expect(await db.auditLog.count({ where: { entityType: "Task", entityId: task.cableServers, action: "attachment.removed", actorId: people.doer.id } })).toBe(1);
    const [plan] = await recordAttachments("milestone", ms.racks);
    expect(await removeRecordAttachment(as(people.doer), plan.id)).toEqual({ error: "You cannot remove this file." });
  });

  it("are still taken by a closed task (a file is not one of its fields)", async () => {
    await db.projectTask.update({ where: { id: task.cableServers }, data: { status: "COMPLETED", percent: 100 } });
    expect(await attachToRecord(as(people.doer), "task", task.cableServers, [file("intp181-handover.txt")])).toEqual({ ok: true, count: 1 });
  });

  it("go with a deleted task, or a milestone deleted for good, stored files included", async () => {
    const taskFile = await db.attachment.findFirstOrThrow({ where: { projectTaskId: task.labelServers } });
    await deleteTask(projectId, task.labelServers, people.admin);
    expect(await db.attachment.count({ where: { id: taskFile.id } })).toBe(0);
    expect(existsSync(storagePath(taskFile.storageKey))).toBe(false);
    const milestoneFile = await db.attachment.findFirstOrThrow({ where: { milestoneId: ms.servers } });
    // Phase 190: Delete moves the milestone to the trash, files kept; Delete in the trash removes them.
    await deleteMilestone(projectId, ms.servers, people.admin);
    expect(await db.attachment.count({ where: { id: milestoneFile.id } })).toBe(1);
    expect(await deleteMilestoneForGood(projectId, ms.servers, people.admin)).toBe(true);
    expect(await db.attachment.count({ where: { id: milestoneFile.id } })).toBe(0);
    expect(existsSync(storagePath(milestoneFile.storageKey))).toBe(false);
  });

  it("go out of reach with a trashed project", async () => {
    await trashProject(projectId, people.admin);
    expect(await recordAttachmentAccess(as(people.admin, all), { kind: "milestone", id: ms.racks })).toBeNull();
    expect(await recordAttachmentAccess(as(people.admin, all), { kind: "task", id: task.fitRacks })).toBeNull();
  });
});
