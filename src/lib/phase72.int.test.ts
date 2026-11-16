// Phase 72: a project's milestone order ("Organize").
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addMilestone, deleteMilestone, moveMilestone } from "@/lib/projects/milestones";
import { saveProject } from "@/lib/projects/service";

const MARK = "@p72.int.test";
const P = "INTP72 ";
let actor: { id: string; name: string; type: "user" };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true, milestones: { select: { id: true } } } });
  const ids = projects.flatMap((p) => [p.id, ...p.milestones.map((m) => m.id)]);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

const order = async (projectId: string) =>
  (await db.projectMilestone.findMany({ where: { projectId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { title: true } })).map((m) => m.title);

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `owner${MARK}`, name: "P72 Owner", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("milestone order", () => {
  it("moves a milestone up or down, renumbering past gaps, and stops at the ends", async () => {
    const p = await saveProject(null, { title: `${P}Office move`, ownerId: actor.id }, actor);
    for (const t of ["Plan", "Pack", "Move", "Unpack"]) await addMilestone(p.id, t, null, actor);
    const pack = await db.projectMilestone.findFirstOrThrow({ where: { projectId: p.id, title: "Pack" } });
    await deleteMilestone(p.id, pack.id, actor);
    // The rest close up after a delete (Phase 190: it waits in the trash, out of the order).
    expect((await db.projectMilestone.findMany({ where: { projectId: p.id, deletedAt: null }, orderBy: { sortOrder: "asc" } })).map((m) => m.sortOrder)).toEqual([0, 1, 2]);
    const unpack = await db.projectMilestone.findFirstOrThrow({ where: { projectId: p.id, title: "Unpack" } });
    expect(await moveMilestone(p.id, unpack.id, "up", actor)).toBe(true);
    expect(await order(p.id)).toEqual(["Plan", "Unpack", "Move"]);
    expect((await db.projectMilestone.findMany({ where: { projectId: p.id, deletedAt: null }, orderBy: { sortOrder: "asc" } })).map((m) => m.sortOrder)).toEqual([0, 1, 2]);
    const plan = await db.projectMilestone.findFirstOrThrow({ where: { projectId: p.id, title: "Plan" } });
    expect(await moveMilestone(p.id, plan.id, "up", actor)).toBe(false);
    expect(await moveMilestone(p.id, plan.id, "down", actor)).toBe(true);
    expect(await order(p.id)).toEqual(["Unpack", "Plan", "Move"]);
    expect(await db.auditLog.count({ where: { entityId: plan.id, action: "milestone.moved" } })).toBe(1);
  });

  it("moves two milestones at once without sharing a place", async () => {
    const p = await saveProject(null, { title: `${P}Parallel`, ownerId: actor.id }, actor);
    for (const t of ["A", "B", "C", "D"]) await addMilestone(p.id, t, null, actor);
    const [b, c] = await Promise.all(["B", "C"].map((t) => db.projectMilestone.findFirstOrThrow({ where: { projectId: p.id, title: t } })));
    await Promise.all([moveMilestone(p.id, b.id, "up", actor), moveMilestone(p.id, c.id, "down", actor)]);
    const orders = (await db.projectMilestone.findMany({ where: { projectId: p.id }, select: { sortOrder: true } })).map((m) => m.sortOrder).sort();
    expect(orders).toEqual([0, 1, 2, 3]);
  });
});
