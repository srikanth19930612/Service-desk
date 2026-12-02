// Phase 323: Hand over work on a project's Members tab gives the selected members' open tasks and
// milestones to an active member, or to nobody, through the Tasks and Milestones tabs' Assign owner.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { addMilestone } from "@/lib/projects/milestones";
import { handOverWork } from "@/lib/projects/members";
import { saveProject, saveTask, type Actor } from "@/lib/projects/service";

const MARK = "@p323.int.test";
const P = "INTP323 ";
const who = {} as Record<"admin" | "leaver" | "taker" | "benched" | "watcher", Actor>;

async function cleanup() {
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = projects.map((p) => p.id);
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const all: Grant[] = [
  { module: "projects", action: "view", scope: "ALL" },
  { module: "projects", action: "edit", scope: "ALL" },
  { module: "projects", action: "delete", scope: "ALL" },
];
const as = (a: Actor, grants: Grant[] = []): CurrentUser => ({ id: a.id, name: a.name, email: `${a.id}${MARK}`, userType: "TECHNICIAN", siteId: null, grants, groupIds: [], siteIds: [] });
const ops = (o: Partial<Record<"view" | "add" | "edit" | "delete" | "full", boolean>>) => ({ view: false, add: false, edit: false, delete: false, full: false, ...o });

beforeAll(async () => {
  await cleanup();
  for (const n of ["admin", "leaver", "taker", "benched", "watcher"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P323 ${n}`, userType: "TECHNICIAN" } });
    who[n] = { id: u.id, name: u.name, type: "user" };
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** A project whose leaver (on the bench) owns open, completed and canceled tasks and an open and a closed milestone. */
async function setup(name: string) {
  const projectId = (await saveProject(null, { title: `${P}${name}`, ownerId: who.admin.id }, who.admin)).id;
  const doer = await db.projectRole.create({ data: { name: `${P}${name} doer`, visibility: "PROJECTS", permissions: { projects: ops({ view: true }), milestones: ops({ view: true, edit: true }), tasks: ops({ view: true, edit: true }) } } });
  const watcher = await db.projectRole.create({ data: { name: `${P}${name} watcher`, visibility: "PROJECTS", permissions: { projects: ops({ view: true }), milestones: ops({ view: true }), tasks: ops({ view: true }) } } });
  await db.projectMember.createMany({
    data: [
      { projectId, userId: who.leaver.id, roleId: doer.id, isActive: false },
      { projectId, userId: who.taker.id, roleId: doer.id },
      { projectId, userId: who.benched.id, roleId: doer.id, isActive: false },
      { projectId, userId: who.watcher.id, roleId: watcher.id },
    ],
  });
  const milestone = (await addMilestone(projectId, "Racks", null, who.admin, who.taker.id)).id;
  const closedMilestone = (await addMilestone(projectId, "Old racks", null, who.admin, who.taker.id)).id;
  const task = async (title: string, ownerId: string) => (await saveTask(projectId, null, { title, ownerId }, who.admin)).id;
  const t = {
    open: await task("Fit racks", who.taker.id),
    started: await task("Label racks", who.taker.id),
    completed: await task("Order racks", who.taker.id),
    canceled: await task("Paint racks", who.taker.id),
    theirs: await task("Cable racks", who.taker.id),
  };
  // Owned by the leaver since (made while they were active), then the leaver benched.
  await db.projectTask.updateMany({ where: { id: { in: [t.open, t.started, t.completed, t.canceled] } }, data: { ownerId: who.leaver.id } });
  await db.projectTask.update({ where: { id: t.started }, data: { status: "IN_PROGRESS" } });
  await db.projectTask.update({ where: { id: t.completed }, data: { status: "COMPLETED", percent: 100 } });
  await db.projectTask.update({ where: { id: t.canceled }, data: { status: "CANCELED" } });
  await db.projectMilestone.updateMany({ where: { id: { in: [milestone, closedMilestone] } }, data: { ownerId: who.leaver.id } });
  await db.projectMilestone.update({ where: { id: closedMilestone }, data: { done: true } });
  return { projectId, t, milestone, closedMilestone };
}
const ownerOfTask = async (id: string) => (await db.projectTask.findUniqueOrThrow({ where: { id }, select: { ownerId: true } })).ownerId;
const ownerOfMilestone = async (id: string) => (await db.projectMilestone.findUniqueOrThrow({ where: { id }, select: { ownerId: true } })).ownerId;

describe("handing over a member's work", () => {
  it("gives their open tasks and milestones to an active member, leaving finished work", async () => {
    const { projectId, t, milestone, closedMilestone } = await setup("To taker");
    const r = await handOverWork(as(who.admin, all), projectId, [who.leaver.id], who.taker.id);
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/2 task/);
    expect(await ownerOfTask(t.open)).toBe(who.taker.id);
    expect(await ownerOfTask(t.started)).toBe(who.taker.id);
    expect(await ownerOfTask(t.completed)).toBe(who.leaver.id);
    expect(await ownerOfTask(t.canceled)).toBe(who.leaver.id);
    expect(await ownerOfMilestone(milestone)).toBe(who.taker.id);
    expect(await ownerOfMilestone(closedMilestone)).toBe(who.leaver.id);
    // A second time there is nothing open left.
    expect(await handOverWork(as(who.admin, all), projectId, [who.leaver.id], who.taker.id)).toEqual({ ok: true, message: "The selected members have no open tasks or milestones." });
  });

  it("leaves their open work unassigned with Nobody", async () => {
    const { projectId, t, milestone } = await setup("To nobody");
    expect((await handOverWork(as(who.admin, all), projectId, [who.leaver.id], "none")).ok).toBe(true);
    expect(await ownerOfTask(t.open)).toBeNull();
    expect(await ownerOfMilestone(milestone)).toBeNull();
    expect(await ownerOfTask(t.theirs)).toBe(who.taker.id);
  });

  it("refuses an inactive or outside new owner, someone who may not manage the members, and no selection", async () => {
    const { projectId, t } = await setup("Refused");
    expect(await handOverWork(as(who.admin, all), projectId, [who.leaver.id], who.benched.id)).toEqual({ error: "Choose an active member of the project, or Nobody." });
    expect(await handOverWork(as(who.admin, all), projectId, [who.leaver.id], "not-a-member")).toEqual({ error: "Choose an active member of the project, or Nobody." });
    expect(await handOverWork(as(who.admin, all), projectId, [who.leaver.id], null)).toEqual({ error: "Choose who takes their work, or Nobody." });
    expect(await handOverWork(as(who.watcher), projectId, [who.leaver.id], who.taker.id)).toEqual({ error: "You cannot change this project's members." });
    expect(await handOverWork(as(who.admin, all), projectId, [], who.taker.id)).toEqual({ error: "Select at least one member." });
    expect(await ownerOfTask(t.open)).toBe(who.leaver.id);
  });

  it("leaves the new owner's own work where it is when they are selected too", async () => {
    const { projectId, t } = await setup("Self");
    await handOverWork(as(who.admin, all), projectId, [who.leaver.id, who.taker.id], who.taker.id);
    expect(await ownerOfTask(t.open)).toBe(who.taker.id);
    expect(await ownerOfTask(t.theirs)).toBe(who.taker.id);
  });
});
