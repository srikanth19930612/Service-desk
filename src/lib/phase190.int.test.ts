// Phase 190: a project's Trashed Milestones, as in the reference. Delete moves a milestone to the
// trash with its tasks; Restore brings both back; Delete in the trash (or the daily purge, after 30
// days) removes them for good. While in the trash they are left out of every reader of milestones
// and project tasks, which the guard test at the end checks one by one.
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadQueue } from "@/lib/activity-queue-data";
import type { CurrentUser } from "@/lib/auth/user-context";
import { copyProject, saveProjectAsTemplate } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { listTasks } from "@/lib/my-tasks";
import type { Grant } from "@/lib/permissions";
import { projectDependencies } from "@/lib/projects/dependency-data";
import { projectFeeds } from "@/lib/projects/feeds";
import { ganttProjects } from "@/lib/projects/gantt-data";
import { bulkMilestones, deleteMilestone, deleteMilestoneForGood, deleteMilestonesForGood, moveMilestone, purgeTrashedMilestones, restoreMilestones, saveMilestone, trashedMilestones } from "@/lib/projects/milestones";
import { associationCounts } from "@/lib/projects/panel";
import { resourcePlan } from "@/lib/projects/resource-plan-data";
import { resourceLoad } from "@/lib/projects/resources";
import { closingCost, openChildren, scheduleProblems } from "@/lib/projects/rules";
import { saveProject, saveProjectRule, saveTask, type Actor } from "@/lib/projects/service";
import { trashRange } from "@/lib/projects/trash";
import { attachToRecord, recordAttachmentAccess } from "@/lib/record-attachments";
import { linkReleaseMilestone } from "@/lib/record-links";
import { createRelease } from "@/lib/releases/service";
import { removeFiles, storagePath } from "@/lib/storage";
import { taskContext } from "@/lib/tasks/context";
import { sendTaskEndReminders } from "@/lib/tasks/end-reminders";
import { parentOf, sendTaskOverdueNotices } from "@/lib/tasks/notices";
import { addTaskLink, logTaskTime, setProjectTaskMilestone, startTaskTimer } from "@/lib/tasks/operations";
import { taskPosition } from "@/lib/tasks/order";
import { sendTaskStartReminders } from "@/lib/tasks/reminders";

const MARK = "@p190.int.test";
const P = "INTP190 ";
const DAY = 86_400_000;
type Person = Actor & { email: string };
const people = {} as Record<"admin" | "lead", Person>;
const all = (actions: string[]): Grant[] => actions.map((action) => ({ module: "projects", action, scope: "ALL" as const }));
const as = (p: Person, grants: Grant[]): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants });
const admin = () => as(people.admin, [...all(["view", "edit", "create", "delete"]), { module: "releases", action: "view", scope: "ALL" }]);
// A member whose project role may edit milestones but not delete them.
const lead = () => as(people.lead, [{ module: "projects", action: "view", scope: "OWN" }, { module: "projects", action: "edit", scope: "OWN" }]);
const ops = (o: Partial<Record<"view" | "add" | "edit" | "delete" | "full", boolean>>) => ({ view: false, add: false, edit: false, delete: false, full: false, ...o });
const file = (name: string) => new File(["hello"], name, { type: "text/plain" });
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

async function cleanup() {
  const files = await db.attachment.findMany({ where: { fileName: { startsWith: "intp190" } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
  await removeFiles(files);
  await db.attachment.deleteMany({ where: { fileName: { startsWith: "intp190" } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const recordIds = [...ids(projects), ...ids(releases)];
  await db.taskTimer.deleteMany({ where: { userId: { in: ids(users) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: recordIds } } });
  await db.release.deleteMany({ where: { id: { in: ids(releases) } } });
  await db.project.deleteMany({ where: { id: { in: ids(projects) } } });
  await db.projectTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids(users) } }, { entityId: { in: recordIds } }] } });
  await db.notification.deleteMany({ where: { userId: { in: ids(users) } } });
  await db.user.deleteMany({ where: { id: { in: ids(users) } } });
}

const project = async (title: string, extra: Record<string, unknown> = {}) => (await saveProject(null, { title: `${P}${title}`, ownerId: people.admin.id, ...extra }, people.admin)).id;
const milestone = async (projectId: string, title: string) => (await saveMilestone(projectId, null, { title, ownerId: people.admin.id }, people.admin)).id;
const task = async (projectId: string, title: string, milestoneId: string | null, extra: Record<string, unknown> = {}) =>
  (await saveTask(projectId, null, { title, milestoneId, ownerId: people.admin.id, ...extra }, people.admin)).id;
const live = (projectId: string) => db.projectMilestone.findMany({ where: { projectId, deletedAt: null }, orderBy: { sortOrder: "asc" }, select: { title: true, sortOrder: true } });

beforeAll(async () => {
  await cleanup();
  for (const n of ["admin", "lead"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P190 ${n}`, userType: "TECHNICIAN" } });
    people[n] = { id: u.id, name: u.name, type: "user", email: u.email };
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("Delete moves a milestone to the trash", () => {
  it("takes its tasks along, keeps their files and dependencies inside it, and drops what reaches outside", async () => {
    const id = await project("Office move");
    const [desks, wiring] = [await milestone(id, "Desks"), await milestone(id, "Wiring"), await milestone(id, "Boxes")];
    const [order, fit, cable] = [await task(id, "Order desks", desks), await task(id, "Fit desks", desks), await task(id, "Run cables", wiring)];
    await addTaskLink(admin(), "project", fit, order);
    await addTaskLink(admin(), "project", cable, fit);
    expect(await attachToRecord(admin(), "milestone", desks, [file("intp190-plan.txt")])).toEqual({ ok: true, count: 1 });
    await startTaskTimer(admin(), "project", fit);
    const release = (await createRelease({ title: `${P}Desk firmware` }, people.admin)).id;
    await linkReleaseMilestone(release, desks, people.admin);

    const before = Date.now();
    await deleteMilestone(id, desks, people.admin);
    const m = await db.projectMilestone.findUniqueOrThrow({ where: { id: desks }, select: { deletedAt: true } });
    expect(m.deletedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    const tasks = await db.projectTask.findMany({ where: { id: { in: [order, fit, cable] } }, select: { id: true, trashedAt: true } });
    expect(tasks.find((t) => t.id === order)?.trashedAt?.getTime()).toBe(m.deletedAt!.getTime());
    expect(tasks.find((t) => t.id === fit)?.trashedAt?.getTime()).toBe(m.deletedAt!.getTime());
    expect(tasks.find((t) => t.id === cable)?.trashedAt).toBeNull();
    // Fit waits on Order (both inside): kept for a restore. Run cables waited on Fit: gone.
    expect(await db.projectTaskLink.count({ where: { taskId: fit, dependsOnId: order } })).toBe(1);
    expect(await db.projectTaskLink.count({ where: { taskId: cable } })).toBe(0);
    expect(await db.taskTimer.count({ where: { taskId: fit } })).toBe(0);
    expect(await db.releaseMilestoneLink.count({ where: { milestoneId: desks } })).toBe(0);
    expect(await db.attachment.count({ where: { milestoneId: desks } })).toBe(1);
    // The live milestones close up their order.
    expect(await live(id)).toEqual([
      { title: "Wiring", sortOrder: 0 },
      { title: "Boxes", sortOrder: 1 },
    ]);
    expect(await db.auditLog.count({ where: { entityId: id, action: "project.milestone_trashed" } })).toBe(1);
    // Nor can it go to the trash twice.
    await expect(deleteMilestone(id, desks, people.admin)).rejects.toThrow("That milestone no longer exists.");
  });

  it("is what the Milestones tab's Delete does, with its own message", async () => {
    const id = await project("Bulk delete");
    const a = await milestone(id, "Alpha");
    expect(await bulkMilestones(admin(), id, [a], "delete", null)).toEqual({ ok: true, message: "1 milestone(s) moved to the trash." });
    // One already in the trash is not touched again.
    expect(await bulkMilestones(admin(), id, [a], "delete", null)).toEqual({ error: "0 milestone(s) moved to the trash. 1 could not be moved to the trash." });
  });
});

describe("the trash view", () => {
  it("lists the trashed milestones, newest first, to people who may delete milestones", async () => {
    const id = await project("Listing");
    const [old, recent] = [await milestone(id, "Old one"), await milestone(id, "Recent one")];
    await task(id, "Under old", old);
    await deleteMilestone(id, old, people.admin);
    await deleteMilestone(id, recent, people.admin);
    await db.projectMilestone.update({ where: { id: old }, data: { deletedAt: new Date(Date.now() - 10 * DAY) } });
    const rows = await trashedMilestones(admin(), id, null);
    expect(rows?.map((r) => [r.title, r.tasks, r.owner])).toEqual([
      ["Recent one", 0, "P190 admin"],
      ["Old one", 1, "P190 admin"],
    ]);
    expect((await trashedMilestones(admin(), id, trashRange("last_24_hours", new Date(), "UTC", 1)))?.map((r) => r.title)).toEqual(["Recent one"]);
    // A member whose role may not delete milestones has no trash.
    const role = await db.projectRole.create({ data: { name: `${P}Editor`, visibility: "PROJECTS", permissions: { projects: ops({ view: true }), milestones: ops({ view: true, edit: true }), tasks: ops({ view: true }) } } });
    await db.projectMember.create({ data: { projectId: id, userId: people.lead.id, roleId: role.id } });
    expect(await trashedMilestones(lead(), id, null)).toBeNull();
    await expect(restoreMilestones(lead(), id, [old])).rejects.toThrow("You cannot delete milestones in this project.");
    await expect(deleteMilestonesForGood(lead(), id, [old])).rejects.toThrow("You cannot delete milestones in this project.");
  });
});

describe("Restore", () => {
  it("brings a milestone back with its tasks, last in the order", async () => {
    const id = await project("Restore");
    const [a, b] = [await milestone(id, "First"), await milestone(id, "Second")];
    const t = await task(id, "Under first", a);
    await deleteMilestone(id, a, people.admin);
    expect(await restoreMilestones(admin(), id, [a, b])).toBe(1);
    expect(await live(id)).toEqual([
      { title: "Second", sortOrder: 0 },
      { title: "First", sortOrder: 1 },
    ]);
    expect(await db.projectTask.findUniqueOrThrow({ where: { id: t }, select: { trashedAt: true } })).toEqual({ trashedAt: null });
    expect(await taskContext(admin(), "project", t)).not.toBeNull();
    expect(await db.auditLog.count({ where: { entityId: id, action: "project.milestone_restored" } })).toBe(1);
    // Not in the trash any more: nothing to restore, nothing to delete for good.
    expect(await restoreMilestones(admin(), id, [a])).toBe(0);
    expect(await deleteMilestoneForGood(id, a, people.admin)).toBe(false);
  });
});

describe("Delete for good", () => {
  it("removes the milestone, its tasks, comments and files; the time logged stays on the project", async () => {
    const id = await project("For good");
    const m = await milestone(id, "Racks");
    const t = await task(id, "Fit racks", m);
    await db.projectComment.create({ data: { projectId: id, milestoneId: m, authorId: people.admin.id, body: "Mind the floor" } });
    expect(await attachToRecord(admin(), "task", t, [file("intp190-photo.txt")])).toEqual({ ok: true, count: 1 });
    await logTaskTime(admin(), "project", t, { minutes: 30, description: null, typeId: null, otherCharges: 0 });
    const stored = await db.attachment.findMany({ where: { fileName: "intp190-photo.txt" }, select: { storageKey: true } });
    await deleteMilestone(id, m, people.admin);
    expect(await deleteMilestonesForGood(admin(), id, [m])).toBe(1);
    expect(await db.projectMilestone.count({ where: { id: m } })).toBe(0);
    expect(await db.projectTask.count({ where: { id: t } })).toBe(0);
    expect(await db.projectComment.count({ where: { milestoneId: m } })).toBe(0);
    expect(await db.attachment.count({ where: { storageKey: { in: stored.map((s) => s.storageKey) } } })).toBe(0);
    for (const s of stored) expect(existsSync(storagePath(s.storageKey))).toBe(false);
    expect(await db.timeEntry.findMany({ where: { projectId: id }, select: { minutes: true, projectTaskId: true } })).toEqual([{ minutes: 30, projectTaskId: null }]);
    const row = await db.auditLog.findFirstOrThrow({ where: { entityId: id, action: "project.milestone_purged" } });
    expect([row.actorId, row.actorType, (row.changes as { detail: string }).detail]).toEqual([people.admin.id, "user", "Racks"]);
  });

  it("happens by itself 30 days after a milestone went to the trash", async () => {
    // Today: the shared database's own trash loses only what the purge would take anyway.
    const now = new Date();
    const id = await project("Purge");
    const [longAgo, recent] = [await milestone(id, "Long ago"), await milestone(id, "Recent")];
    for (const m of [longAgo, recent]) await deleteMilestone(id, m, people.admin);
    await db.projectMilestone.update({ where: { id: longAgo }, data: { deletedAt: new Date(now.getTime() - 31 * DAY) } });
    await db.projectMilestone.update({ where: { id: recent }, data: { deletedAt: new Date(now.getTime() - 29 * DAY) } });
    expect(await purgeTrashedMilestones(now)).toBeGreaterThanOrEqual(1);
    expect(await db.projectMilestone.count({ where: { id: longAgo } })).toBe(0);
    expect(await db.projectMilestone.count({ where: { id: recent } })).toBe(1);
    const row = await db.auditLog.findFirstOrThrow({ where: { entityId: id, action: "project.milestone_purged" } });
    expect([row.actorId, row.actorType]).toEqual([null, "system"]);
  });
});

describe("while in the trash", () => {
  // One project with a live milestone and task, and a trashed one of each, set up to be picked by
  // every reader: open, owned, overdue, with a start and end reminder due, an estimate and a cost.
  const ctx = {} as Record<"id" | "keep" | "gone" | "keepTask" | "goneTask" | "release", string>;
  const soon = () => new Date(Date.now() + 30 * 60_000);
  const reminders = (extra: Record<string, unknown>) => ({ notifyBeforeMinutes: 60, notifyBeforeEndMinutes: 60, estimatedHours: 5, additionalCost: 7, ...extra });

  beforeAll(async () => {
    ctx.id = await project("Guard", { startDate: new Date("2026-01-01T00:00:00Z"), endDate: new Date("2027-12-31T00:00:00Z") });
    ctx.keep = await milestone(ctx.id, "Kept milestone");
    ctx.gone = await milestone(ctx.id, "Gone milestone");
    ctx.keepTask = await task(ctx.id, "Kept task", ctx.keep, reminders({ startDate: soon() }));
    ctx.goneTask = await task(ctx.id, "Gone task", ctx.gone, reminders({ startDate: soon() }));
    // A trashed task outside the schedule, without dates: strict management would refuse it.
    await task(ctx.id, "Gone loose end", ctx.gone);
    ctx.release = (await createRelease({ title: `${P}Guard release` }, people.admin)).id;
    await linkReleaseMilestone(ctx.release, ctx.keep, people.admin);
    await deleteMilestone(ctx.id, ctx.gone, people.admin);
    // Due the day before yesterday (set after the trash, by hand): overdue at the real time.
    await db.projectTask.updateMany({ where: { id: { in: [ctx.keepTask, ctx.goneTask] } }, data: { dueDate: new Date(Date.now() - 2 * DAY) } });
  });

  const shows = (value: unknown) => {
    const text = JSON.stringify(value);
    expect(text).not.toContain(ctx.goneTask);
    expect(text).not.toContain(ctx.gone);
    expect(text).not.toContain("Gone task");
    expect(text).not.toContain("Gone milestone");
  };

  it("is left out of every list, chart and count", async () => {
    const lists = {
      gantt: await ganttProjects(admin(), { view: "all", projectIds: [ctx.id] }),
      dependencies: await projectDependencies(admin(), ctx.id),
      plan: await resourcePlan(admin(), ctx.id, {}, { zone: "UTC", first: 1, now: new Date() }),
      myTasks: await listTasks(admin(), { who: "mine", open: true }),
      queue: await loadQueue(admin(), { view: "mine", showing: "tasks", from: new Date(Date.now() - DAY), to: new Date(Date.now() + DAY) }),
    };
    for (const [name, value] of Object.entries(lists)) {
      // Each one shows the kept task or milestone, so an empty answer cannot pass.
      expect(JSON.stringify(value), name).toMatch(new RegExp(`${ctx.keepTask}|${ctx.keep}|Kept task|Kept milestone`));
      shows(value);
    }
    // The person's load counts the kept task only (one open task, its 5 hours).
    expect(await resourceLoad(admin(), { projectId: ctx.id })).toEqual([expect.objectContaining({ userId: people.admin.id, openTasks: 1, remainingHours: 5 })]);
    // The feed keeps the project's own lines (that a milestone went), not the trashed milestone's own history.
    const feeds = await projectFeeds(admin(), { q: `${P}Guard` });
    expect(feeds.some((e) => e.milestone?.id === ctx.keep)).toBe(true);
    expect(feeds.some((e) => e.milestone?.id === ctx.gone)).toBe(false);
    expect(feeds.find((e) => e.title === "Milestone moved to the trash")).toMatchObject({ detail: "Gone milestone", deleted: true });
    expect(await associationCounts(admin(), ctx.id)).toMatchObject({ milestoneReleases: 1 });
    expect(await taskPosition("project", { id: ctx.keepTask, projectId: ctx.id })).toEqual({ position: 1, of: 1 });
    expect(await taskPosition("project", { id: ctx.goneTask, projectId: ctx.id })).toBeNull();
    expect(await (await parentOf(db, "project", ctx.id)).openTasks()).toBe(1);
    expect(await openChildren(db, ctx.id)).toBe(2);
    // Only the kept milestone (no dates) breaks strict management; the trashed ones are not asked.
    expect(await scheduleProblems(db, ctx.id, { startDate: new Date("2026-01-01T00:00:00Z"), endDate: new Date("2027-12-31T00:00:00Z") })).toBe(1);
    expect(await closingCost(db, ctx.id)).toBe(7);
  });

  it("is not on its own pages, nor its files", async () => {
    expect(await taskContext(admin(), "project", ctx.goneTask)).toBeNull();
    expect(await recordAttachmentAccess(admin(), { kind: "task", id: ctx.goneTask })).toBeNull();
    expect(await recordAttachmentAccess(admin(), { kind: "milestone", id: ctx.gone })).toBeNull();
    expect(await recordAttachmentAccess(admin(), { kind: "milestone", id: ctx.keep })).toBe("edit");
  });

  it("takes no tasks, links, moves or time", async () => {
    await expect(saveTask(ctx.id, null, { title: "Late arrival", milestoneId: ctx.gone }, people.admin)).rejects.toThrow("That milestone is not part of this project.");
    await expect(saveTask(ctx.id, ctx.goneTask, { title: "Edited" }, people.admin)).rejects.toThrow("That task no longer exists.");
    await expect(setProjectTaskMilestone(admin(), ctx.keepTask, ctx.gone)).rejects.toThrow("Choose a milestone of this project.");
    await expect(addTaskLink(admin(), "project", ctx.keepTask, ctx.goneTask)).rejects.toThrow("Choose a task of the same record.");
    await expect(logTaskTime(admin(), "project", ctx.goneTask, { minutes: 5, description: null, typeId: null, otherCharges: 0 })).rejects.toThrow();
    await expect(linkReleaseMilestone(ctx.release, ctx.gone, people.admin)).rejects.toThrow("That milestone no longer exists.");
    expect(await moveMilestone(ctx.id, ctx.gone, "up", people.admin)).toBe(false);
    expect(await bulkMilestones(admin(), ctx.id, [ctx.gone], "close", null)).toMatchObject({ error: expect.stringContaining("0 milestone(s) closed") });
  });

  it("is left out of copies and templates", async () => {
    const copy = await copyProject(ctx.id, people.admin, { title: `${P}Guard copy`, withPlan: true });
    const copied = await db.project.findUniqueOrThrow({ where: { id: copy.id }, select: { milestones: { select: { title: true } }, tasks: { select: { title: true } } } });
    expect(copied).toEqual({ milestones: [{ title: "Kept milestone" }], tasks: [{ title: "Kept task" }] });
    const template = await saveProjectAsTemplate(ctx.id, `${P}Guard template`, people.admin);
    shows(await db.projectTemplate.findUniqueOrThrow({ where: { id: template.id }, select: { milestones: true, tasks: true } }));
  });

  it("adds nothing to the added-up effort", async () => {
    await saveProjectRule(ctx.id, "aggregateEffort", true, people.admin);
    expect(await db.project.findUniqueOrThrow({ where: { id: ctx.id }, select: { estimatedHours: true } })).toEqual({ estimatedHours: 5 });
  });

  it("gets no reminders or overdue notices", async () => {
    // The jobs run at the real time and claim nothing else ahead of it: overdue first, then a day
    // two days ahead with both reminders set to three days before (Phase 411: a day begins and ends
    // where the desk is).
    const both = { where: { id: { in: [ctx.keepTask, ctx.goneTask] } } };
    await sendTaskOverdueNotices();
    await db.projectTask.updateMany({ ...both, data: { startDate: new Date(Date.now() + 2 * DAY), dueDate: new Date(Date.now() + 2 * DAY), notifyBeforeMinutes: 3 * 1440, notifyBeforeEndMinutes: 3 * 1440 } });
    await sendTaskStartReminders();
    await sendTaskEndReminders();
    const rows = await db.projectTask.findMany({ where: { id: { in: [ctx.keepTask, ctx.goneTask] } }, select: { id: true, startRemindedFor: true, endRemindedFor: true, overdueNotifiedFor: true } });
    const kept = rows.find((r) => r.id === ctx.keepTask)!;
    const gone = rows.find((r) => r.id === ctx.goneTask)!;
    expect([kept.startRemindedFor, kept.endRemindedFor, kept.overdueNotifiedFor].every(Boolean)).toBe(true);
    expect([gone.startRemindedFor, gone.endRemindedFor, gone.overdueNotifiedFor]).toEqual([null, null, null]);
  });

  it("comes back whole on Restore", async () => {
    expect(await restoreMilestones(admin(), ctx.id, [ctx.gone])).toBe(1);
    expect(await taskContext(admin(), "project", ctx.goneTask)).not.toBeNull();
    expect(await openChildren(db, ctx.id)).toBe(5);
  });
});
