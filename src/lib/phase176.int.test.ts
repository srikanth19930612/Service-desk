// Phase 176: a project's Milestones tab: its views on real milestones, and Close, Pick up,
// Assign owner and Delete on the selected ones within the person's project role.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { inMilestoneView, type MilestoneView } from "@/lib/projects/milestone-list";
import { addMilestone, bulkMilestones } from "@/lib/projects/milestones";
import { saveProject, saveProjectRule, saveTask, type Actor } from "@/lib/projects/service";

const MARK = "@p176.int.test";
const P = "INTP176 ";
let admin: Actor;
let bob: Actor;
let outsider: Actor;
let projectId = "";
const ms: Record<string, string> = {};
const zone = "Asia/Kolkata";
const today = "2026-11-14";

async function cleanup() {
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true, milestones: { select: { id: true } } } });
  const pids = projects.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { entityType: "Project", entityId: { in: pids } } });
  await db.auditLog.deleteMany({ where: { entityType: "ProjectMilestone", entityId: { in: projects.flatMap((p) => p.milestones.map((m) => m.id)) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const full: Grant[] = [
  { module: "projects", action: "view", scope: "ALL" },
  { module: "projects", action: "edit", scope: "ALL" },
  { module: "projects", action: "delete", scope: "ALL" },
];
const as = (a: Actor, grants: Grant[] = full) => ({ id: a.id, name: a.name, grants, groupIds: [], siteIds: [] });
const owners = async () => Object.fromEntries((await db.projectMilestone.findMany({ where: { projectId }, select: { title: true, ownerId: true } })).map((m) => [m.title, m.ownerId]));

beforeAll(async () => {
  await cleanup();
  const mk = async (n: string): Promise<Actor> => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P176 ${n}`, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" };
  };
  admin = await mk("admin");
  bob = await mk("bob");
  outsider = await mk("outsider");
  projectId = (await saveProject(null, { title: `${P}Office move`, ownerId: admin.id }, admin)).id;
  await db.projectMember.create({ data: { projectId, userId: bob.id } });
  const add = async (title: string, due: string | null) => (ms[title] = (await addMilestone(projectId, title, due ? new Date(`${due}T00:00:00Z`) : null, admin)).id);
  await add("Plan", "2026-11-01");
  await add("Pack", "2026-11-20");
  await add("Move", null);
  await add("Unpack", "2026-11-30");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the Milestones tab's views on real milestones", () => {
  it("split open milestones by their schedule end and completed ones by when they ended", async () => {
    // Plan closed late (after 1 November), Pack closed on time.
    await db.projectMilestone.update({ where: { id: ms.Plan }, data: { done: true, statusId: "pstatus_closed", actualEnd: new Date("2026-11-03T06:00:00Z") } });
    await db.projectMilestone.update({ where: { id: ms.Pack }, data: { done: true, statusId: "pstatus_closed", actualEnd: new Date("2026-11-10T06:00:00Z") } });
    await db.projectMilestone.update({ where: { id: ms.Unpack }, data: { dueDate: new Date("2026-11-12T00:00:00Z") } });
    const rows = await db.projectMilestone.findMany({ where: { projectId }, orderBy: { sortOrder: "asc" }, select: { title: true, done: true, dueDate: true, actualEnd: true } });
    const view = (v: MilestoneView) => rows.filter((m) => inMilestoneView(v, m, today, zone)).map((m) => m.title);
    expect(view("all")).toEqual(["Plan", "Pack", "Move", "Unpack"]);
    expect(view("onTrack")).toEqual(["Move"]);
    expect(view("overdue")).toEqual(["Unpack"]);
    expect(view("completedOnTime")).toEqual(["Pack"]);
    expect(view("completedLate")).toEqual(["Plan"]);
  });
});

describe("Close, Pick up, Assign owner and Delete on the selected milestones", () => {
  it("need a selection, and the edit (or delete) permission", async () => {
    expect(await bulkMilestones(as(admin), projectId, [], "close", null)).toEqual({ error: "Select at least one milestone." });
    const viewOnly = as(bob, [{ module: "projects", action: "view", scope: "ALL" }]);
    expect((await bulkMilestones(viewOnly, projectId, [ms.Move], "close", null)).error).toMatch(/cannot change/);
    // Someone outside the project, without project-wide rights, does not see it at all.
    const own = as(outsider, [
      { module: "projects", action: "view", scope: "OWN" },
      { module: "projects", action: "edit", scope: "OWN" },
    ]);
    expect((await bulkMilestones(own, projectId, [ms.Move], "close", null)).error).toMatch(/cannot change/);
  });

  it("pick up and assign to project members only", async () => {
    expect(await bulkMilestones(as(bob), projectId, [ms.Move, ms.Unpack], "pickup", null)).toEqual({ ok: true, message: "2 milestone(s) picked up." });
    expect(await owners()).toMatchObject({ Move: bob.id, Unpack: bob.id });
    const r = await bulkMilestones(as(admin), projectId, [ms.Move], "assign", outsider.id);
    expect(r.error).toBe("0 milestone(s) assigned. 1 could not be assigned: Choose an active member of the project.");
    expect(await bulkMilestones(as(admin), projectId, [ms.Move], "assign", "none")).toEqual({ ok: true, message: "1 milestone(s) assigned." });
    expect(await owners()).toMatchObject({ Move: null });
    expect(await bulkMilestones(as(admin), projectId, [ms.Move], "assign", null)).toEqual({ error: "Choose an owner, or Nobody." });
  });

  it("close the open ones, keep the project's closure rule, and say what was left", async () => {
    // "Prevent closure with open items": Unpack has an open task.
    await saveProjectRule(projectId, "preventOpenClosure", true, admin);
    await saveTask(projectId, null, { title: `${P}Unpack the boxes`, milestoneId: ms.Unpack }, admin);
    const r = await bulkMilestones(as(admin), projectId, [ms.Move, ms.Unpack, ms.Plan], "close", null);
    expect(r).toEqual({ ok: true, message: "1 milestone(s) closed. 2 could not be closed: Close the milestone's open tasks first (1 open)." });
    const rows = Object.fromEntries((await db.projectMilestone.findMany({ where: { projectId }, select: { title: true, done: true, actualEnd: true } })).map((m) => [m.title, m]));
    expect(rows.Move.done).toBe(true);
    expect(rows.Move.actualEnd).not.toBeNull();
    expect(rows.Unpack.done).toBe(false);
  });

  it("delete the selected ones: to the trash, with their tasks (Phase 190)", async () => {
    // A team member (the role cannot delete milestones), with no project-wide edit grant.
    const member = as(bob, [
      { module: "projects", action: "view", scope: "ALL" },
      { module: "projects", action: "edit", scope: "OWN" },
    ]);
    expect((await bulkMilestones(member, projectId, [ms.Unpack], "delete", null)).error).toBe("You cannot delete milestones in this project.");
    expect(await bulkMilestones(as(admin), projectId, [ms.Unpack, "not-a-milestone"], "delete", null)).toEqual({ ok: true, message: "1 milestone(s) moved to the trash. 1 could not be moved to the trash." });
    expect(await db.projectMilestone.count({ where: { id: ms.Unpack, deletedAt: { not: null } } })).toBe(1);
    expect(await db.projectTask.count({ where: { projectId, title: `${P}Unpack the boxes`, milestoneId: ms.Unpack, trashedAt: { not: null } } })).toBe(1);
    // The order of the rest closes up: 1, 2, 3.
    expect((await db.projectMilestone.findMany({ where: { projectId, deletedAt: null }, orderBy: { sortOrder: "asc" }, select: { sortOrder: true } })).map((m) => m.sortOrder)).toEqual([0, 1, 2]);
  });
});
