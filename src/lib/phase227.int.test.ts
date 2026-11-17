// Phase 227: a project's % completed, actual hours and actual cost in custom views, worked out as the
// project list shows them, through the list's own custom view step on real projects.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { customViewState } from "@/lib/custom-view-page";
import { db } from "@/lib/db";
import { saveProject, type Actor } from "@/lib/projects/service";
import type { Condition } from "@/lib/record-criteria";

const MARK = "@p227.int.test";
const P = "INTP227 ";
let admin: Actor;
const ids: Record<string, string> = {};

async function cleanup() {
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = projects.map((p) => p.id);
  await db.timeEntry.deleteMany({ where: { projectId: { in: pids } } });
  await db.auditLog.deleteMany({ where: { entityType: "Project", entityId: { in: pids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `admin${MARK}`, name: "P227 Admin", userType: "TECHNICIAN" } });
  admin = { id: a.id, name: a.name, type: "user" };
  for (const [key, data] of [
    // Its tasks: one done, one half done, one not started, and a trashed one done that does not count: 50%.
    ["tasks", {}],
    // A figure entered by hand wins over its tasks.
    ["entered", { percentComplete: 80 }],
    // Closed with its cost worked out: the stored cost wins over the time logged.
    ["closed", { percentComplete: 100, actualCost: 1200 }],
    // No tasks, nothing logged: 0%, no hours, no cost.
    ["idle", {}],
  ] as const) {
    const p = await saveProject(null, { title: `${P}${key}`, ownerId: a.id }, admin);
    ids[key] = p.id;
    await db.project.update({ where: { id: p.id }, data: data as Prisma.ProjectUpdateInput });
  }
  await db.projectTask.createMany({
    data: [
      { projectId: ids.tasks, title: `${P}t1`, percent: 100 },
      { projectId: ids.tasks, title: `${P}t2`, percent: 50 },
      { projectId: ids.tasks, title: `${P}t3`, percent: 0 },
      { projectId: ids.tasks, title: `${P}t4`, percent: 100, trashedAt: new Date() },
      { projectId: ids.entered, title: `${P}e1`, percent: 0 },
    ],
  });
  // Logged: "tasks" 90 minutes for 30 plus 5 of other charges; "closed" 3 hours for 60.
  await db.timeEntry.createMany({
    data: [
      { projectId: ids.tasks, minutes: 60, cost: 20 },
      { projectId: ids.tasks, minutes: 30, cost: 10, otherCharges: 5 },
      { projectId: ids.closed, minutes: 180, cost: 60 },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

async function view(conditions: Condition[], match: "all" | "any" = "all") {
  const cvs = await customViewState("projects", admin.id, { cv: JSON.stringify({ match, conditions }) });
  const rows = await db.project.findMany({ where: { AND: [{ title: { startsWith: P } }, cvs.where as Prisma.ProjectWhereInput] }, select: { title: true } });
  return rows.map((r) => r.title.slice(P.length)).sort();
}

describe("a project's worked-out figures in custom views", () => {
  it("read % completed as the list does: the figure entered, else the live tasks' progress", async () => {
    expect(await view([{ field: "percentComplete", operator: "is", value: "50" }])).toEqual(["tasks"]);
    expect(await view([{ field: "percentComplete", operator: "gte", value: "80" }])).toEqual(["closed", "entered"]);
    expect(await view([{ field: "percentComplete", operator: "lt", value: "1" }])).toEqual(["idle"]);
    expect(await view([{ field: "percentComplete", operator: "between", value: ["90", "40"] }])).toEqual(["entered", "tasks"]);
  });

  it("read the actual hours from the time logged, empty when none is", async () => {
    expect(await view([{ field: "actualHours", operator: "is", value: "1.5" }])).toEqual(["tasks"]);
    expect(await view([{ field: "actualHours", operator: "gt", value: "2" }])).toEqual(["closed"]);
    expect(await view([{ field: "actualHours", operator: "isEmpty" }])).toEqual(["entered", "idle"]);
    expect(await view([{ field: "actualHours", operator: "isNot", value: "1.5" }])).toEqual(["closed", "entered", "idle"]);
  });

  it("read the actual cost from closure, else the time logged with its other charges", async () => {
    expect(await view([{ field: "actualCost", operator: "is", value: "35" }])).toEqual(["tasks"]);
    expect(await view([{ field: "actualCost", operator: "gt", value: "1000" }])).toEqual(["closed"]);
    expect(await view([{ field: "actualCost", operator: "isNotEmpty" }])).toEqual(["closed", "tasks"]);
    expect(await view([{ field: "actualCost", operator: "notBetween", value: ["30", "40"] }])).toEqual(["closed", "entered", "idle"]);
  });

  it("join them with stored columns", async () => {
    expect(await view([{ field: "percentComplete", operator: "gt", value: "0" }, { field: "actualHours", operator: "isEmpty" }])).toEqual(["entered"]);
    expect(await view([{ field: "actualCost", operator: "gt", value: "1000" }, { field: "title", operator: "contains", value: "idle" }], "any")).toEqual(["closed", "idle"]);
  });
});
