// Phase 410: a copied project keeps which task waits on which, also when its tasks share a sort
// position; and the resource timeline places a project task by its calendar days.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { copyProject } from "@/lib/copy-records";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { resourcePlan } from "@/lib/projects/resource-plan-data";
import { saveProject, saveTask } from "@/lib/projects/service";

const MARK = "@p410.int.test";
const P = "INTP410 ";
const day = (s: string) => new Date(`${s}T00:00:00Z`);
let actor: { id: string; name: string; type: "user" };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const ids = (await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.project.deleteMany({ where: { id: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `lead${MARK}`, name: "P410 lead", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("copying a project", () => {
  it("keeps the dependencies between the tasks copied", async () => {
    const p = await saveProject(null, { title: `${P}Original` }, actor);
    const id: Record<string, string> = {};
    for (const title of ["Survey", "Order", "Fit", "Test", "Dropped"]) id[title] = (await saveTask(p.id, null, { title: `${P}${title}` }, actor)).id;
    // Every task in the same place, as tasks added by hand can be.
    await db.projectTask.updateMany({ where: { projectId: p.id }, data: { sortOrder: 0 } });
    const link = (task: string, on: string) => ({ taskId: id[task], dependsOnId: id[on] });
    await db.projectTaskLink.createMany({ data: [link("Order", "Survey"), link("Fit", "Order"), link("Test", "Survey"), link("Test", "Fit"), link("Test", "Dropped"), link("Dropped", "Survey")] });
    await db.projectTask.update({ where: { id: id.Dropped }, data: { trashedAt: new Date() } });

    const waits = async (projectId: string) =>
      (await db.projectTaskLink.findMany({ where: { task: { projectId } }, select: { task: { select: { title: true, projectId: true } }, dependsOn: { select: { title: true, projectId: true } } } }))
        .map((l) => {
          expect(l.dependsOn.projectId).toBe(l.task.projectId);
          return `${l.task.title.replace(P, "")} after ${l.dependsOn.title.replace(P, "")}`;
        })
        .sort();
    const copy = await copyProject(p.id, actor, { title: `${P}Copy`, withPlan: true });
    // The trashed task is not copied, nor what waited on it or it waited on.
    expect(await waits(copy.id)).toEqual(["Fit after Order", "Order after Survey", "Test after Fit", "Test after Survey"]);
    expect(await waits(p.id)).toHaveLength(6);
    // In the order they were added.
    const titles = (await db.projectTask.findMany({ where: { projectId: copy.id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { title: true } })).map((t) => t.title.replace(P, ""));
    expect(titles).toEqual(["Survey", "Order", "Fit", "Test"]);
    // Without its plan a copy has neither.
    const bare = await copyProject(p.id, actor, { title: `${P}Bare` });
    expect(await db.projectTask.count({ where: { projectId: bare.id } })).toBe(0);
  });
});

describe("the resource timeline", () => {
  it("fills each scheduled day for the viewer, and keeps the days to print", async () => {
    const grants: Grant[] = [{ module: "projects", action: "view", scope: "OWN" }];
    const p = await saveProject(null, { title: `${P}Days` }, actor);
    await saveTask(p.id, null, { title: `${P}Two days`, ownerId: actor.id, startDate: day("2026-11-03"), dueDate: day("2026-11-04") }, actor);
    await saveTask(p.id, null, { title: `${P}One day`, ownerId: actor.id, startDate: day("2026-11-06"), dueDate: day("2026-11-06") }, actor);
    for (const [zone, first, last] of [
      ["Asia/Kolkata", "2026-11-02T18:30:00.000Z", "2026-11-04T18:30:00.000Z"],
      ["America/New_York", "2026-11-03T05:00:00.000Z", "2026-11-05T05:00:00.000Z"],
    ]) {
      const plan = (await resourcePlan({ id: actor.id, grants, groupIds: [], siteIds: [] }, p.id, { zoom: "days", on: "2026-11-03" }, { zone, first: 7, now: day("2026-11-03") }))!;
      const row = plan.rows.find((r) => r.label === "P410 lead")!;
      expect(row.unscheduled).toEqual([]);
      expect(row.bars.map((b) => b.task.title.replace(P, ""))).toEqual(["Two days", "One day"]);
      const [two, one] = row.bars;
      expect([two.task.startDate!.toISOString(), two.task.dueDate!.toISOString()]).toEqual([first, last]);
      // Two of the seven days from the first, one of them from the fourth; the dates kept are the days entered.
      expect([two.left, two.width, one.left, one.width].map((n) => Math.round((n / 100) * 7 * 1000) / 1000)).toEqual([0, 2, 3, 1]);
      expect(two.task.days).toEqual({ start: day("2026-11-03"), due: day("2026-11-04") });
    }
  });
});
