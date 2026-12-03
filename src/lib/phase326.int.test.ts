// Phase 326: changing a technician to a requester (Phase 301) also unassigns their open project tasks
// and milestones and puts them on the bench of the projects they do not manage; finished work, the
// projects they manage and projects in the trash stay as they are.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addMilestone } from "@/lib/projects/milestones";
import { saveProject, saveTask, type Actor } from "@/lib/projects/service";
import { changeToRequester } from "@/lib/users/to-requester";

const MARK = "@p326.int.test";
const P = "INTP326 ";
let admin: Actor;

async function cleanup() {
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = projects.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: pids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: users.map((u) => u.id) } }, { entityId: { in: users.map((u) => u.id) } }] } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `admin${MARK}`, name: "P326 Admin", userType: "TECHNICIAN" } });
  admin = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("changing a technician to a requester", () => {
  it("unassigns their open project work and benches them where they do not manage", async () => {
    const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P326 Tech", userType: "TECHNICIAN" } });
    const role = await db.projectRole.findFirstOrThrow();
    const work = await saveProject(null, { title: `${P}Office move`, ownerId: admin.id }, admin);
    const managed = await saveProject(null, { title: `${P}Data centre`, ownerId: tech.id }, admin);
    const trashed = await saveProject(null, { title: `${P}Trashed`, ownerId: admin.id }, admin);
    await db.projectMember.createMany({ data: [work, trashed].map((p) => ({ projectId: p.id, userId: tech.id, roleId: role.id })) });
    const t = {
      open: (await saveTask(work.id, null, { title: "Fit racks" }, admin)).id,
      done: (await saveTask(work.id, null, { title: "Order racks" }, admin)).id,
      inTrash: (await saveTask(trashed.id, null, { title: "Paint" }, admin)).id,
    };
    await db.projectTask.updateMany({ where: { id: { in: Object.values(t) } }, data: { ownerId: tech.id } });
    await db.projectTask.update({ where: { id: t.done }, data: { status: "COMPLETED" } });
    const milestone = await addMilestone(work.id, "Racks", null, admin);
    const closedMilestone = await addMilestone(work.id, "Old racks", null, admin);
    await db.projectMilestone.updateMany({ where: { id: { in: [milestone.id, closedMilestone.id] } }, data: { ownerId: tech.id } });
    await db.projectMilestone.update({ where: { id: closedMilestone.id }, data: { done: true } });
    await db.project.update({ where: { id: trashed.id }, data: { isDeleted: true, deletedAt: new Date() } });

    expect(await changeToRequester(tech.id, admin)).toEqual({ requests: 0, problems: 0, changes: 0, releases: 0, tasks: 0, projectTasks: 1, milestones: 1, projects: 1 });
    const ownerOf = async (id: string) => (await db.projectTask.findUniqueOrThrow({ where: { id }, select: { ownerId: true } })).ownerId;
    expect(await ownerOf(t.open)).toBeNull();
    expect(await ownerOf(t.done)).toBe(tech.id);
    expect(await ownerOf(t.inTrash)).toBe(tech.id);
    expect((await db.projectMilestone.findUniqueOrThrow({ where: { id: milestone.id } })).ownerId).toBeNull();
    expect((await db.projectMilestone.findUniqueOrThrow({ where: { id: closedMilestone.id } })).ownerId).toBe(tech.id);
    const member = (projectId: string) => db.projectMember.findUniqueOrThrow({ where: { projectId_userId: { projectId, userId: tech.id } }, select: { isActive: true } });
    expect((await member(work.id)).isActive).toBe(false);
    // The project they manage keeps them, active; the trashed one is left alone.
    expect((await member(managed.id)).isActive).toBe(true);
    expect((await member(trashed.id)).isActive).toBe(true);
    // Each change is in the project's history, with the reason.
    const history = await db.auditLog.findMany({ where: { entityType: "Project", entityId: work.id, action: { in: ["project.task_updated", "project.milestone_owner", "project.member_status"] }, actorId: admin.id }, orderBy: { createdAt: "asc" }, select: { action: true, changes: true } });
    expect(history).toEqual([
      { action: "project.task_updated", changes: { detail: "Fit racks: P326 Tech no longer owns it", reason: "Technician changed to requester" } },
      { action: "project.milestone_owner", changes: { detail: "Racks: P326 Tech no longer owns it", reason: "Technician changed to requester" } },
      { action: "project.member_status", changes: { detail: "P326 Tech: Inactive", reason: "Technician changed to requester" } },
    ]);
  });
});
