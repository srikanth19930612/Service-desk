// Phase 211: the project list sorted by the reference's columns, on real projects: managers by name
// with none last both ways, priority in its Setup order, Created by, and % completed, actual hours
// and actual cost worked out as the project's page shows them (a trashed milestone's tasks left out).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { orderFor } from "@/lib/list-table";
import { PROJECT_SORTS } from "@/lib/projects/list";
import { saveProject, type Actor } from "@/lib/projects/service";
import { loggedTime, projectSortIds } from "@/lib/projects/sort-ids";

const MARK = "@p211.int.test";
const P = "INTP211 ";
let admin: Actor;
const ids: Record<string, string> = {};
const mine: Prisma.ProjectWhereInput = { title: { startsWith: P }, isDeleted: false };
const named = (list: string[]) => list.map((id) => Object.keys(ids).find((k) => ids[k] === id));

async function cleanup() {
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = projects.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { entityType: "Project", entityId: { in: pids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.priority.deleteMany({ where: { name: { startsWith: P } } });
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = async (n: string, name: string) => db.user.create({ data: { email: `${n}${MARK}`, name, userType: "TECHNICIAN" } });
  const [a, bob, ann] = await Promise.all([mk("admin", "P211 Admin"), mk("bob", "bob P211"), mk("ann", "Ann P211")]);
  admin = { id: a.id, name: a.name, type: "user" };
  // Ranked by Setup order, against their names: "Z first" comes first.
  const zFirst = await db.priority.create({ data: { name: `${P}Z first`, sortOrder: -900 } });
  const aLast = await db.priority.create({ data: { name: `${P}A last`, sortOrder: 900 } });
  for (const [key, ownerId, data] of [
    ["one", bob.id, { priorityId: aLast.id, createdById: ann.id }],
    // Saving makes the creator the manager when none is given: cleared here.
    ["two", null, { ownerId: null, priorityId: zFirst.id, createdById: null, percentComplete: 80, actualCost: 70 }],
    ["three", ann.id, { priorityId: null, createdById: bob.id }],
  ] as const) {
    const p = await saveProject(null, { title: `${P}${key}`, ownerId }, admin);
    ids[key] = p.id;
    await db.project.update({ where: { id: p.id }, data });
  }
  // "one": two tasks half done (an even 50%) and a trashed milestone's task at 100% that does not count.
  const trashed = await db.projectMilestone.create({ data: { projectId: ids.one, title: `${P}gone`, deletedAt: new Date() } });
  await db.projectTask.createMany({
    data: [
      { projectId: ids.one, title: `${P}t1`, percent: 100 },
      { projectId: ids.one, title: `${P}t2`, percent: 0 },
      { projectId: ids.one, title: `${P}t3`, percent: 100, milestoneId: trashed.id, trashedAt: new Date() },
    ],
  });
  // Time logged: "one" 90 minutes for 30, "three" 30 minutes for 10 plus 5 of other charges; "two" nothing.
  await db.timeEntry.createMany({
    data: [
      { projectId: ids.one, minutes: 60, cost: 20 },
      { projectId: ids.one, minutes: 30, cost: 10 },
      { projectId: ids.three, minutes: 30, cost: 10, otherCharges: 5 },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the project list's sorts worked out per project", () => {
  it("put managers and creators by name, case aside, with none last whichever way", async () => {
    expect(named(await projectSortIds(mine, "owner", "asc"))).toEqual(["three", "one", "two"]);
    expect(named(await projectSortIds(mine, "owner", "desc"))).toEqual(["one", "three", "two"]);
    // "one" was created by Ann, "three" by bob, "two" by nobody known.
    expect(named(await projectSortIds(mine, "createdBy", "asc"))).toEqual(["one", "three", "two"]);
  });

  it("put priority in its Setup order, not by name", async () => {
    expect(named(await projectSortIds(mine, "priority", "asc"))).toEqual(["two", "one", "three"]);
    expect(named(await projectSortIds(mine, "priority", "desc"))).toEqual(["one", "two", "three"]);
  });

  it("put % completed, actual hours and actual cost as the project's page shows them", async () => {
    // 80 entered by hand, 50 from the live tasks, 0 without tasks.
    expect(named(await projectSortIds(mine, "percent", "desc"))).toEqual(["two", "one", "three"]);
    // 1.5 h and 0.5 h logged; none logged comes last.
    expect(named(await projectSortIds(mine, "actualHours", "asc"))).toEqual(["three", "one", "two"]);
    expect(named(await projectSortIds(mine, "actualHours", "desc"))).toEqual(["one", "three", "two"]);
    // 70 worked out at closure, 30 and 15 logged.
    expect(named(await projectSortIds(mine, "actualCost", "desc"))).toEqual(["two", "one", "three"]);
    // The list's own filter is kept.
    expect(named(await projectSortIds({ AND: [mine, { id: { not: ids.two } }] }, "actualCost", "asc"))).toEqual(["three", "one"]);
  });

  it("put Status by name in the database, and read the time logged per project", async () => {
    const order = (await db.project.findMany({ where: mine, orderBy: orderFor(PROJECT_SORTS.status, "asc") as Prisma.ProjectOrderByWithRelationInput[], select: { id: true } })).map((p) => p.id);
    expect(order).toHaveLength(3);
    const logged = await loggedTime([ids.one, ids.two, ids.three]);
    expect(logged.get(ids.one)).toEqual({ entries: 2, minutes: 90, cost: 30 });
    expect(logged.get(ids.three)).toEqual({ entries: 1, minutes: 30, cost: 15 });
    expect(logged.has(ids.two)).toBe(false);
    expect((await loggedTime([])).size).toBe(0);
  });
});
