// Phase 149: a move on the project task board changes one field through the task's own save,
// so the project's rules and the task's records apply as they do on the task form.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { moveInput } from "@/lib/projects/board";
import { moveBoardTask } from "@/lib/projects/board-move";
import { saveProjectRule, saveProject, saveTask, setMember } from "@/lib/projects/service";

const MARK = "@p149.int.test";
const P = "INTP149 ";
const ids: Record<string, string> = {};
const actor = (key: string) => ({ id: ids[key], name: `P149 ${key}`, type: "user" as const });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: projects.map((p) => p.id) } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: projects.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.priority.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  for (const key of ["lead", "member", "doer", "outsider"]) ids[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P149 ${key}`, userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("moving a card on the task board", () => {
  it("sets the priority, owner or progress of its column, under the project's rules", async () => {
    const p = await saveProject(null, { title: `${P}Board` }, actor("lead"));
    await setMember(p.id, ids.member, "prole_member", actor("lead"));
    const t = await saveTask(p.id, null, { title: "Cable the racks", percent: 40 }, actor("lead"));
    const high = await db.priority.findFirstOrThrow({ where: { isActive: true }, orderBy: { sortOrder: "desc" } });
    const move = (input: ReturnType<typeof moveInput>) => saveTask(p.id, t.id, input!, actor("lead"));
    const row = () => db.projectTask.findUniqueOrThrow({ where: { id: t.id } });

    await move(moveInput("priority", high.id, { percent: 40 }));
    await move(moveInput("owner", ids.member, { percent: 40 }));
    expect(await row()).toMatchObject({ priorityId: high.id, ownerId: ids.member, percent: 40, title: "Cable the racks" });
    // The new owner hears of it, as from the form.
    expect(await db.emailMessage.count({ where: { entityId: p.id, toAddresses: { has: `member${MARK}` } } })).toBeGreaterThan(0);

    await move(moveInput("status", "IN_PROGRESS", { percent: 40 }));
    expect((await row()).percent).toBe(40);
    await move(moveInput("status", "COMPLETED", { percent: 40 }));
    const done = await row();
    expect([done.status, done.percent, done.actualEnd === null]).toEqual(["COMPLETED", 100, false]);

    // With Restrict on, a completed task takes no other change, but moves back to in progress.
    await saveProjectRule(p.id, "restrictCompleted", true, actor("lead"));
    await expect(move(moveInput("priority", "none", { percent: 100 }))).rejects.toThrow(/only its progress can change/);
    await move(moveInput("status", "IN_PROGRESS", { percent: 100 }));
    expect(await row()).toMatchObject({ status: "IN_PROGRESS", percent: 1 });
    await move(moveInput("status", "OPEN", { percent: 1 }));
    expect(await row()).toMatchObject({ status: "OPEN", percent: 0 });
  });

  it("refuses what the board does not offer", async () => {
    const grants: Grant[] = [
      { module: "projects", action: "view", scope: "OWN" },
      { module: "projects", action: "edit", scope: "OWN" },
    ];
    const as = (key: string) => ({ id: ids[key], name: `P149 ${key}`, grants, groupIds: [], siteIds: [] });
    const p = await saveProject(null, { title: `${P}Refusals` }, actor("lead"));
    const ops = { view: true, add: false, edit: true, delete: false, full: false };
    const doer = await db.projectRole.create({ data: { name: `${P}Doer`, visibility: "TASKS", permissions: { projects: ops, milestones: ops, tasks: ops } } });
    await setMember(p.id, ids.doer, doer.id, actor("lead"));
    const t = await saveTask(p.id, null, { title: "Doer's own", ownerId: ids.doer }, actor("lead"));
    const old = await db.priority.create({ data: { name: `${P}Retired`, isActive: false, color: "#999999", sortOrder: 99 } });

    await expect(moveBoardTask(as("lead"), p.id, t.id, "priority", old.id)).rejects.toThrow("Choose an active priority.");
    await expect(moveBoardTask(as("lead"), p.id, t.id, "owner", ids.outsider)).rejects.toThrow("Choose an active member of the project.");
    await expect(moveBoardTask(as("lead"), p.id, t.id, "status", "LOST")).rejects.toThrow("Choose where to move the task.");
    // A role that sees only its own tasks cannot hand one away, but can move it otherwise.
    await expect(moveBoardTask(as("doer"), p.id, t.id, "owner", ids.lead)).rejects.toThrow("You cannot hand this task to someone else.");
    await moveBoardTask(as("doer"), p.id, t.id, "status", "COMPLETED");
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: t.id } })).percent).toBe(100);
    await expect(moveBoardTask(as("outsider"), p.id, t.id, "status", "OPEN")).rejects.toThrow("You cannot change this task.");
  });
});
