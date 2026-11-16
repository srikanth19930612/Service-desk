// Phase 185: a project member's User Status and the Members tab's bulk actions: an inactive member
// is on the bench (their role gives them nothing, they are not taken as a new owner), the manager
// stays an active member, and Delete, Assign project role and Assign user status on selections.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { moveBoardTask } from "@/lib/projects/board-move";
import { bulkMembers } from "@/lib/projects/members";
import { addMilestone, saveMilestone } from "@/lib/projects/milestones";
import { projectAccess, projectWhereFor, saveProject, saveTask, setMember, setMemberStatus, type Actor } from "@/lib/projects/service";

const MARK = "@p185.int.test";
const P = "INTP185 ";
const who = {} as Record<"admin" | "ana" | "ben" | "cy" | "gone", Actor>;
let projectId = "";
let lead = "";
let doer = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = projects.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.project.deleteMany({ where: { id: { in: ids } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

const own: Grant[] = [
  { module: "projects", action: "view", scope: "OWN" },
  { module: "projects", action: "edit", scope: "OWN" },
];
const as = (a: Actor, grants: Grant[] = own) => ({ id: a.id, name: a.name, grants, groupIds: [], siteIds: [] });
const ops = (o: Partial<Record<"view" | "add" | "edit" | "delete" | "full", boolean>>) => ({ view: false, add: false, edit: false, delete: false, full: false, ...o });
const member = (userId: string) => db.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } }, select: { isActive: true, roleId: true } });

beforeAll(async () => {
  await cleanup();
  for (const n of ["admin", "ana", "ben", "cy", "gone"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P185 ${n}`, userType: "TECHNICIAN" } });
    who[n] = { id: u.id, name: u.name, type: "user" };
  }
  projectId = (await saveProject(null, { title: `${P}Office move`, ownerId: who.admin.id }, who.admin)).id;
  lead = (await db.projectRole.create({ data: { name: `${P}Lead`, visibility: "PROJECTS", permissions: { projects: ops({ view: true, edit: true }), milestones: ops({ view: true, edit: true }), tasks: ops({ view: true, edit: true }) } } })).id;
  doer = (await db.projectRole.create({ data: { name: `${P}Doer`, visibility: "PROJECTS", permissions: { projects: ops({ view: true }), milestones: ops({ view: true }), tasks: ops({ view: true, edit: true }) } } })).id;
  for (const n of ["ana", "ben", "cy", "gone"] as const) await setMember(projectId, who[n].id, doer, who.admin);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a member's user status", () => {
  it("puts a member on the bench: their role gives them nothing, and back", async () => {
    expect(await projectAccess(as(who.ana), projectId)).not.toBeNull();
    await setMemberStatus(projectId, who.ana.id, false, who.admin);
    expect((await member(who.ana.id))?.isActive).toBe(false);
    expect(await projectAccess(as(who.ana), projectId)).toBeNull();
    expect(await db.project.count({ where: { AND: [projectWhereFor(as(who.ana), "view")!, { id: projectId }] } })).toBe(0);
    expect(await db.auditLog.count({ where: { entityId: projectId, action: "project.member_status", changes: { path: ["detail"], equals: "P185 ana: Inactive" } } })).toBe(1);
    await setMemberStatus(projectId, who.ana.id, true, who.admin);
    expect(await projectAccess(as(who.ana), projectId)).not.toBeNull();
  });

  it("keeps the project manager active", async () => {
    await expect(setMemberStatus(projectId, who.admin.id, false, who.admin)).rejects.toThrow("The project manager stays active.");
    await expect(setMemberStatus(projectId, "nobody", false, who.admin)).rejects.toThrow("not a member");
  });

  it("is not taken as a new owner, but an owner on the bench is kept", async () => {
    const kept = await addMilestone(projectId, "Pack", null, who.admin, who.ben.id);
    const task = await saveTask(projectId, null, { title: "Label boxes", ownerId: who.ben.id }, who.admin);
    await setMemberStatus(projectId, who.ben.id, false, who.admin);
    await expect(addMilestone(projectId, "Unpack", null, who.admin, who.ben.id)).rejects.toMatchObject({ fieldErrors: { ownerId: ["Choose an active member of the project."] } });
    await expect(moveBoardTask(as(who.admin, [{ module: "projects", action: "edit", scope: "ALL" }, { module: "projects", action: "view", scope: "ALL" }]), projectId, task.id, "owner", who.ben.id)).rejects.toThrow("Choose an active member of the project.");
    // The milestone they own still saves with them as its owner.
    await saveMilestone(projectId, kept.id, { title: "Pack the boxes", ownerId: who.ben.id }, who.admin);
    expect((await db.projectMilestone.findUniqueOrThrow({ where: { id: kept.id } })).ownerId).toBe(who.ben.id);
    await setMemberStatus(projectId, who.ben.id, true, who.admin);
  });

  it("is made active again when the member becomes the project manager", async () => {
    await setMemberStatus(projectId, who.cy.id, false, who.admin);
    await saveProject(projectId, { title: `${P}Office move`, ownerId: who.cy.id }, who.admin);
    expect((await member(who.cy.id))?.isActive).toBe(true);
    await saveProject(projectId, { title: `${P}Office move`, ownerId: who.admin.id }, who.admin);
  });
});

describe("Delete, Assign project role and Assign user status on the selected members", () => {
  it("need a selection and the right to manage the members", async () => {
    expect(await bulkMembers(as(who.admin), projectId, [], "delete", null)).toEqual({ error: "Select at least one member." });
    expect(await bulkMembers(as(who.ana), projectId, [who.ben.id], "delete", null)).toEqual({ error: "You cannot change this project's members." });
    expect(await bulkMembers(as(who.admin), projectId, [who.ben.id], "role", null)).toEqual({ error: "Choose the project role." });
    expect(await bulkMembers(as(who.admin), projectId, [who.ben.id], "status", "away")).toEqual({ error: "Choose the user status." });
  });

  it("give the selected members a role, and only members", async () => {
    expect(await bulkMembers(as(who.admin), projectId, [who.ana.id, who.ben.id, "not-a-member"], "role", lead)).toEqual({ ok: true, message: "2 member(s) given the role. 1 could not be given it." });
    expect((await member(who.ana.id))?.roleId).toBe(lead);
    expect(await db.projectMember.count({ where: { projectId, userId: "not-a-member" } })).toBe(0);
  });

  it("set the user status, never the manager's", async () => {
    expect(await bulkMembers(as(who.admin), projectId, [who.ana.id, who.admin.id], "status", "inactive")).toEqual({
      ok: true,
      message: "1 member(s) updated. 1 could not be updated: The project manager stays active. Change the manager first.",
    });
    expect((await member(who.ana.id))?.isActive).toBe(false);
    expect(await bulkMembers(as(who.admin), projectId, [who.ana.id], "status", "active")).toEqual({ ok: true, message: "1 member(s) updated." });
  });

  it("remove the selected members, never the manager, even ones whose account is switched off", async () => {
    await db.user.update({ where: { id: who.gone.id }, data: { isActive: false } });
    expect(await bulkMembers(as(who.admin), projectId, [who.gone.id, who.cy.id, who.admin.id], "delete", null)).toEqual({
      ok: true,
      message: "2 member(s) removed. 1 could not be removed: The project manager stays a member. Change the manager first.",
    });
    expect(await member(who.gone.id)).toBeNull();
    expect(await member(who.cy.id)).toBeNull();
    expect(await member(who.admin.id)).not.toBeNull();
  });
});
