// Phase 191: the Milestones tab's List view as the reference has it: each person's columns and a
// Created by on every milestone, set however the milestone is made (the form, Quick add, a project
// template, a copied project) and filled for older milestones from their history.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { copyProject } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { listColumnsFor, saveListColumns } from "@/lib/list-columns-store";
import { addMilestone, saveMilestone } from "@/lib/projects/milestones";
import { saveProject, type Actor } from "@/lib/projects/service";

const MARK = "@p191.int.test";
const P = "INTP191 ";
const who = {} as Record<"ana" | "ben", Actor>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: projects.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.projectTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  for (const n of ["ana", "ben"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P191 ${n}`, userType: "TECHNICIAN" } });
    who[n] = { id: u.id, name: u.name, type: "user" };
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const creators = async (projectId: string) =>
  (await db.projectMilestone.findMany({ where: { projectId }, orderBy: { sortOrder: "asc" }, select: { title: true, createdBy: { select: { name: true } } } })).map((m) => [m.title, m.createdBy?.name ?? null]);

describe("Created by", () => {
  it("is the person who added the milestone, on the form or by Quick add", async () => {
    const id = (await saveProject(null, { title: `${P}Office move`, ownerId: who.ana.id }, who.ana)).id;
    await saveMilestone(id, null, { title: "Plan" }, who.ana);
    await addMilestone(id, "Pack", null, who.ben);
    expect(await creators(id)).toEqual([
      ["Plan", "P191 ana"],
      ["Pack", "P191 ben"],
    ]);
    // Editing it later changes nothing there.
    const plan = await db.projectMilestone.findFirstOrThrow({ where: { projectId: id, title: "Plan" } });
    await saveMilestone(id, plan.id, { title: "Plan the move" }, who.ben);
    expect((await creators(id))[0]).toEqual(["Plan the move", "P191 ana"]);
  });

  it("is the person who made the project from a template, or copied it", async () => {
    const templateId = (await db.projectTemplate.create({ data: { name: `${P}Move template`, defaults: { title: `${P}Move` }, milestones: [{ title: "Survey", offsetDays: null }] } })).id;
    const fromTemplate = (await saveProject(null, { title: `${P}From template`, ownerId: who.ana.id }, who.ana, { templateId })).id;
    expect(await creators(fromTemplate)).toEqual([["Survey", "P191 ana"]]);
    const copy = await copyProject(fromTemplate, who.ben, { title: `${P}Copied`, withPlan: true });
    expect(await creators(copy.id)).toEqual([["Survey", "P191 ben"]]);
  });

  it("was filled for every older milestone from the history line that says who created it", async () => {
    const [row] = await db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM "ProjectMilestone" m
      JOIN "AuditLog" a ON a."entityType" = 'ProjectMilestone' AND a."entityId" = m.id AND a.action = 'milestone.created'
      JOIN "User" u ON u.id = a."actorId"
      WHERE m."createdById" IS DISTINCT FROM a."actorId"`;
    expect(Number(row.n)).toBe(0);
  });

  it("goes empty when the person's account is deleted", async () => {
    const temp = await db.user.create({ data: { email: `temp${MARK}`, name: "P191 temp", userType: "TECHNICIAN" } });
    const id = (await saveProject(null, { title: `${P}Short-lived`, ownerId: who.ana.id }, who.ana)).id;
    await saveMilestone(id, null, { title: "Brief" }, { id: temp.id, name: temp.name, type: "user" });
    await db.auditLog.deleteMany({ where: { actorId: temp.id } });
    await db.user.delete({ where: { id: temp.id } });
    expect(await creators(id)).toEqual([["Brief", null]]);
  });
});

describe("the List view's columns", () => {
  it("are each person's own, in their order, with the reference's defaults", async () => {
    expect((await listColumnsFor(who.ana.id, "projectMilestones")).map((c) => c.key)).toEqual(["owner", "scheduleEnd", "tasks"]);
    await saveListColumns(who.ana.id, "projectMilestones", ["createdBy", "order", "owner"]);
    expect((await listColumnsFor(who.ana.id, "projectMilestones")).map((c) => c.label)).toEqual(["Created by", "Milestone order", "Owned by"]);
    // Someone else keeps the defaults; the project task list keeps its own.
    expect((await listColumnsFor(who.ben.id, "projectMilestones")).map((c) => c.key)).toEqual(["owner", "scheduleEnd", "tasks"]);
    expect((await listColumnsFor(who.ana.id, "projectTasks")).map((c) => c.key)).toEqual(["status", "priority", "owner"]);
    await saveListColumns(who.ana.id, "projectMilestones", null);
    expect((await listColumnsFor(who.ana.id, "projectMilestones")).map((c) => c.key)).toEqual(["owner", "scheduleEnd", "tasks"]);
  });
});
