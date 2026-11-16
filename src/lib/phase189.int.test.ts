// Phase 189: the project Trash as the reference has it: when each project went there, Delete for
// good on the selected trashed projects (the person's delete scope, never a project still in use),
// taking the milestones, tasks, logged time, timers and stored files with it, and the daily purge
// of projects trashed more than 30 days ago.
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { addMilestone } from "@/lib/projects/milestones";
import { deleteProjectForGood, deleteProjectsForGood, purgeTrashedProjects, restoreProjects, saveProject, saveTask, trashProject, type Actor } from "@/lib/projects/service";
import { attachToRecord } from "@/lib/record-attachments";
import { removeFiles, storagePath } from "@/lib/storage";
import { logTaskTime, startTaskTimer } from "@/lib/tasks/operations";

const MARK = "@p189.int.test";
const P = "INTP189 ";
const DAY = 86_400_000;
type Person = Actor & { email: string };
const people = {} as Record<"admin" | "reader", Person>;
const all = (actions: string[]): Grant[] => actions.map((action) => ({ module: "projects", action, scope: "ALL" as const }));
const as = (p: Person, grants: Grant[]): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants });
const admin = () => as(people.admin, all(["view", "edit", "create", "delete"]));
const reader = () => as(people.reader, all(["view", "edit"]));
const file = (name: string) => new File(["hello"], name, { type: "text/plain" });

async function cleanup() {
  const files = await db.attachment.findMany({ where: { fileName: { startsWith: "intp189" } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
  await removeFiles(files);
  await db.attachment.deleteMany({ where: { fileName: { startsWith: "intp189" } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.taskTimer.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: projects.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.auditLog.deleteMany({ where: { action: "project.purged", changes: { path: ["detail"], string_contains: P } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

const project = async (title: string) => (await saveProject(null, { title: `${P}${title}`, ownerId: people.admin.id }, people.admin)).id;

beforeAll(async () => {
  await cleanup();
  for (const n of ["admin", "reader"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P189 ${n}`, userType: "TECHNICIAN" } });
    people[n] = { id: u.id, name: u.name, type: "user", email: u.email };
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the project trash", () => {
  it("records when a project went there, and forgets it on Restore", async () => {
    const id = await project("Office move");
    const before = Date.now();
    await trashProject(id, people.admin);
    const trashed = await db.project.findUniqueOrThrow({ where: { id }, select: { isDeleted: true, deletedAt: true } });
    expect(trashed.isDeleted).toBe(true);
    expect(trashed.deletedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(await restoreProjects(admin(), [id], people.admin)).toBe(1);
    expect(await db.project.findUniqueOrThrow({ where: { id }, select: { isDeleted: true, deletedAt: true } })).toEqual({ isDeleted: false, deletedAt: null });
  });

  it("deletes for good only trashed projects, and only for people who may delete them", async () => {
    const live = await project("Still running");
    expect(await deleteProjectForGood(live, people.admin)).toBe(false);
    expect(await deleteProjectsForGood(admin(), [live], people.admin)).toBe(0);
    expect(await db.project.count({ where: { id: live } })).toBe(1);

    const old = await project("Old move");
    await trashProject(old, people.admin);
    expect(await deleteProjectsForGood(reader(), [old], people.reader)).toBe(0);
    expect(await db.project.count({ where: { id: old } })).toBe(1);
    // Restored meanwhile: no longer the trash's to delete.
    await restoreProjects(admin(), [old], people.admin);
    expect(await deleteProjectForGood(old, people.admin)).toBe(false);
    expect(await db.project.count({ where: { id: old } })).toBe(1);
  });

  it("takes the milestones, tasks, logged time, timers and every stored file with it", async () => {
    const id = await project("Data centre move");
    const milestone = (await addMilestone(id, "Racks", null, people.admin)).id;
    const task = (await saveTask(id, null, { title: "Fit racks", milestoneId: milestone }, people.admin)).id;
    for (const [kind, recordId, name] of [["project", id, "intp189-brief.txt"], ["milestone", milestone, "intp189-rack-plan.txt"], ["task", task, "intp189-photo.txt"]] as const) {
      expect(await attachToRecord(admin(), kind, recordId, [file(name)])).toEqual({ ok: true, count: 1 });
    }
    await logTaskTime(admin(), "project", task, { minutes: 30, description: null, typeId: null, otherCharges: 0 });
    await startTaskTimer(admin(), "project", task);
    const stored = await db.attachment.findMany({ where: { fileName: { in: ["intp189-brief.txt", "intp189-rack-plan.txt", "intp189-photo.txt"] } }, select: { storageKey: true } });
    expect(stored).toHaveLength(3);
    expect(await db.timeEntry.count({ where: { projectId: id } })).toBe(1);

    await trashProject(id, people.admin);
    expect(await deleteProjectsForGood(admin(), [id], people.admin)).toBe(1);
    expect(await db.project.count({ where: { id } })).toBe(0);
    expect(await db.projectMilestone.count({ where: { id: milestone } })).toBe(0);
    expect(await db.projectTask.count({ where: { id: task } })).toBe(0);
    expect(await db.timeEntry.count({ where: { projectId: id } })).toBe(0);
    expect(await db.taskTimer.count({ where: { taskId: task } })).toBe(0);
    expect(await db.attachment.count({ where: { storageKey: { in: stored.map((s) => s.storageKey) } } })).toBe(0);
    for (const s of stored) expect(existsSync(storagePath(s.storageKey))).toBe(false);
    // The history row outlives the project.
    const purged = await db.auditLog.findFirstOrThrow({ where: { entityType: "Project", entityId: id, action: "project.purged" } });
    expect([purged.actorId, purged.actorType]).toEqual([people.admin.id, "user"]);
    expect((purged.changes as { detail: string }).detail).toMatch(new RegExp(`${P}Data centre move$`));
  });
});

describe("the daily purge", () => {
  it("deletes the projects trashed more than 30 days ago, and only those", async () => {
    // Today: the shared database's own trash loses only what the purge would take anyway.
    const now = new Date();
    const [longAgo, recent, unknown] = [await project("Long ago"), await project("Recent"), await project("Unknown")];
    for (const id of [longAgo, recent, unknown]) await trashProject(id, people.admin);
    await db.project.update({ where: { id: longAgo }, data: { deletedAt: new Date(now.getTime() - 31 * DAY) } });
    await db.project.update({ where: { id: recent }, data: { deletedAt: new Date(now.getTime() - 29 * DAY) } });
    // Trashed with no time (by hand): never purged.
    await db.project.update({ where: { id: unknown }, data: { deletedAt: null } });
    expect(await purgeTrashedProjects(now)).toBeGreaterThanOrEqual(1);
    expect(await db.project.count({ where: { id: longAgo } })).toBe(0);
    expect(await db.project.count({ where: { id: { in: [recent, unknown] } } })).toBe(2);
    const purged = await db.auditLog.findFirstOrThrow({ where: { entityId: longAgo, action: "project.purged" } });
    expect([purged.actorId, purged.actorType]).toEqual([null, "system"]);
  });
});
