// Phase 324: "Still with this person" lists their project work: open project tasks and milestones
// they own, open projects they manage, and the projects they are a member of (marked on the bench).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addMilestone } from "@/lib/projects/milestones";
import { saveProject, saveTask, type Actor } from "@/lib/projects/service";
import { getSetting } from "@/lib/settings";
import { workWithPerson } from "@/lib/users/work-with-person";

const MARK = "@p324.int.test";
const P = "INTP324 ";
let admin: Actor;

async function cleanup() {
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = projects.map((p) => p.id);
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `admin${MARK}`, name: "P324 Admin", userType: "TECHNICIAN" } });
  admin = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a person's project work", () => {
  it("lists their open project tasks, milestones and managed projects, and their memberships", async () => {
    const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P324 Tech", userType: "TECHNICIAN" } });
    const prefix = (await getSetting("operations")).projectPrefix;
    const role = await db.projectRole.findFirstOrThrow();
    // A project they work on (on the bench), one they manage, one in the trash and one closed.
    const work = await saveProject(null, { title: `${P}Office move`, ownerId: admin.id }, admin);
    const managed = await saveProject(null, { title: `${P}Data centre`, ownerId: tech.id }, admin);
    const trashed = await saveProject(null, { title: `${P}Trashed`, ownerId: tech.id }, admin);
    const closed = await saveProject(null, { title: `${P}Closed`, ownerId: tech.id }, admin);
    const completed = await db.projectStatus.findFirstOrThrow({ where: { statusType: "COMPLETED" } });
    await db.project.update({ where: { id: trashed.id }, data: { isDeleted: true, deletedAt: new Date() } });
    await db.project.update({ where: { id: closed.id }, data: { statusId: completed.id } });
    await db.projectMember.create({ data: { projectId: work.id, userId: tech.id, roleId: role.id } });
    const milestone = await addMilestone(work.id, "Racks", null, admin);
    const doneMilestone = await addMilestone(work.id, "Old racks", null, admin);
    const t = {
      open: (await saveTask(work.id, null, { title: "Fit racks" }, admin)).id,
      done: (await saveTask(work.id, null, { title: "Order racks" }, admin)).id,
      inTrashedProject: (await saveTask(trashed.id, null, { title: "Paint" }, admin)).id,
    };
    await db.projectTask.updateMany({ where: { id: { in: Object.values(t) } }, data: { ownerId: tech.id } });
    await db.projectTask.update({ where: { id: t.done }, data: { status: "COMPLETED" } });
    await db.projectMilestone.updateMany({ where: { id: { in: [milestone.id, doneMilestone.id] } }, data: { ownerId: tech.id } });
    await db.projectMilestone.update({ where: { id: doneMilestone.id }, data: { done: true } });
    await db.projectMember.update({ where: { projectId_userId: { projectId: work.id, userId: tech.id } }, data: { isActive: false } });

    const { open, namedIn } = await workWithPerson(tech.id, { technician: true });
    const line = (key: string) => open.find((w) => w.key === key);
    expect(line("projectTasks")).toEqual({ key: "projectTasks", label: "Open project tasks owned", count: 1, items: [{ name: `Fit racks (${prefix}${work.number})`, href: `/tasks/project/${t.open}` }] });
    expect(line("projectMilestones")).toEqual({ key: "projectMilestones", label: "Open project milestones owned", count: 1, items: [{ name: `Racks (${prefix}${work.number})`, href: `/projects/${work.id}/milestones/${milestone.id}` }] });
    expect(line("projects")).toEqual({ key: "projects", label: "Open projects managed", count: 1, items: [{ name: `${prefix}${managed.number} ${P}Data centre`, href: `/projects/${managed.id}` }] });
    // saveProject makes the manager a member of the projects they manage.
    expect(namedIn.find((n) => n.key === "projectMembers")?.items).toEqual(
      expect.arrayContaining([{ name: `${prefix}${work.number} ${P}Office move (on the bench)`, href: `/projects/${work.id}?tab=members` }]),
    );
    expect(namedIn.find((n) => n.key === "projectMembers")?.items.some((i) => i.href.includes(trashed.id))).toBe(false);

    // A requester gets no project lines.
    const asRequester = await workWithPerson(tech.id, { technician: false });
    expect(asRequester.open.some((w) => w.key.startsWith("project"))).toBe(false);
    expect(asRequester.namedIn.some((n) => n.key === "projectMembers")).toBe(false);
  });
});
