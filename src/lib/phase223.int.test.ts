// Phase 223: number conditions in custom views, on real projects: the estimated hours and cost, and
// a number additional field, compared and in ranges as the reference's number fields are.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { PROJECT_CRITERIA } from "@/lib/custom-view-catalogues";
import { customKindsOf } from "@/lib/custom-view-fields";
import { db } from "@/lib/db";
import { saveProject, type Actor } from "@/lib/projects/service";
import { parseCriteria, type Condition } from "@/lib/record-criteria";
import { criteriaWhere } from "@/lib/record-criteria-where";

const MARK = "@p223.int.test";
const P = "INTP223 ";
const FIELD = "intp223_seats";
const clock = { now: new Date(), zone: "Asia/Kolkata", firstWeekday: 1 };
let admin: Actor;

async function cleanup() {
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = projects.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { entityType: "Project", entityId: { in: pids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.recordField.deleteMany({ where: { key: FIELD } });
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `admin${MARK}`, name: "P223 Admin", userType: "TECHNICIAN" } });
  admin = { id: a.id, name: a.name, type: "user" };
  await db.recordField.create({ data: { module: "PROJECT", key: FIELD, label: "INTP223 Seats", type: "NUMBER" } });
  for (const [key, data] of [
    ["small", { estimatedHours: 8, estimatedCost: 120.5, customFields: { [FIELD]: 3 } }],
    ["medium", { estimatedHours: 40, estimatedCost: 1500, customFields: { [FIELD]: 12.5 } }],
    ["large", { estimatedHours: 400, estimatedCost: 98000, customFields: { [FIELD]: 120 } }],
    ["unsized", { estimatedHours: null, estimatedCost: null, customFields: {} }],
  ] as const) {
    const p = await saveProject(null, { title: `${P}${key}`, ownerId: a.id }, admin);
    await db.project.update({ where: { id: p.id }, data: data as Prisma.ProjectUpdateInput });
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** The projects a set of conditions keeps, as the list reads a view: checked first, then filtered. */
async function kept(conditions: Condition[], match: "all" | "any" = "all") {
  const { criteria, dropped } = parseCriteria({ match, conditions }, PROJECT_CRITERIA, await customKindsOf("projects"));
  const where = criteriaWhere(criteria, PROJECT_CRITERIA, clock, await customKindsOf("projects")) as Prisma.ProjectWhereInput;
  const rows = await db.project.findMany({ where: { AND: [{ title: { startsWith: P } }, where] }, select: { title: true } });
  return { names: rows.map((r) => r.title.slice(P.length)).sort(), dropped };
}

describe("number conditions on projects", () => {
  it("compare the estimated cost, decimals included", async () => {
    expect((await kept([{ field: "estimatedCost", operator: "gt", value: "1500" }])).names).toEqual(["large"]);
    expect((await kept([{ field: "estimatedCost", operator: "gte", value: "1500" }])).names).toEqual(["large", "medium"]);
    expect((await kept([{ field: "estimatedCost", operator: "lt", value: "120.6" }])).names).toEqual(["small"]);
    expect((await kept([{ field: "estimatedCost", operator: "is", value: "120.50" }])).names).toEqual(["small"]);
  });

  it("take a range either way round, and keep projects without a figure for 'is not' and 'not between'", async () => {
    expect((await kept([{ field: "estimatedHours", operator: "between", value: ["400", "8"] }])).names).toEqual(["large", "medium", "small"]);
    expect((await kept([{ field: "estimatedHours", operator: "between", value: ["10", "50"] }])).names).toEqual(["medium"]);
    expect((await kept([{ field: "estimatedHours", operator: "notBetween", value: ["10", "50"] }])).names).toEqual(["large", "small", "unsized"]);
    expect((await kept([{ field: "estimatedHours", operator: "isNot", value: "40" }])).names).toEqual(["large", "small", "unsized"]);
    expect((await kept([{ field: "estimatedCost", operator: "isEmpty" }])).names).toEqual(["unsized"]);
  });

  it("compare a number additional field as a number", async () => {
    expect((await kept([{ field: `cf.${FIELD}`, operator: "gt", value: "10" }])).names).toEqual(["large", "medium"]);
    expect((await kept([{ field: `cf.${FIELD}`, operator: "lte", value: "12.5" }])).names).toEqual(["medium", "small"]);
    expect((await kept([{ field: `cf.${FIELD}`, operator: "between", value: ["100", "4"] }])).names).toEqual(["medium"]);
    expect((await kept([{ field: `cf.${FIELD}`, operator: "notBetween", value: ["4", "100"] }])).names).toEqual(["large", "small", "unsized"]);
  });

  it("join number conditions with the others, all or any", async () => {
    expect((await kept([{ field: "estimatedHours", operator: "gte", value: "40" }, { field: `cf.${FIELD}`, operator: "lt", value: "50" }])).names).toEqual(["medium"]);
    expect((await kept([{ field: "estimatedHours", operator: "lt", value: "10" }, { field: `cf.${FIELD}`, operator: "gt", value: "100" }], "any")).names).toEqual(["large", "small"]);
  });

  it("leave out a condition that is not a number, or not whole for the hours", async () => {
    const r = await kept([
      { field: "estimatedHours", operator: "gt", value: "7.5" },
      { field: "estimatedCost", operator: "between", value: ["100"] },
      { field: "estimatedCost", operator: "gt", value: "1000" },
    ]);
    expect(r.dropped).toBe(2);
    expect(r.names).toEqual(["large", "medium"]);
  });
});
