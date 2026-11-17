// Phase 215: a list's additional fields as columns and sorts, on real records: the active fields in
// Setup's order, a person's chosen field column kept, and records sorted by a field with empty last.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { listColumnsFor, saveListColumns } from "@/lib/list-columns-store";
import { fieldColumns } from "@/lib/list-fields";
import { fieldSortIds, listFieldDefs } from "@/lib/list-fields-store";
import { createProblem, type ProblemActor } from "@/lib/problems/service";

const MARK = "@p215.int.test";
const P = "INTP215 ";
const KEYS = { seats: "intp215_seats", tier: "intp215_tier", gone: "intp215_gone" };
let actor: ProblemActor;
let techId = "";
const ids: Record<string, string> = {};
const mine: Prisma.ProblemWhereInput = { title: { startsWith: P } };
const named = (list: string[]) => list.map((id) => Object.keys(ids).find((k) => ids[k] === id));

async function cleanup() {
  const problems = await db.problem.findMany({ where: mine, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: problems.map((p) => p.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: problems.map((p) => p.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.recordField.deleteMany({ where: { key: { in: Object.values(KEYS) } } });
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: people.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P215 Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
  techId = u.id;
  await db.recordField.createMany({
    data: [
      { module: "PROBLEM", key: KEYS.tier, label: "INTP215 Tier", type: "SELECT", options: [{ key: "gold", label: "Gold" }, { key: "bronze", label: "Bronze" }], sortOrder: 9001 },
      { module: "PROBLEM", key: KEYS.seats, label: "INTP215 Seats", type: "NUMBER", sortOrder: 9000 },
      { module: "PROBLEM", key: KEYS.gone, label: "INTP215 Gone", type: "TEXT", isActive: false },
    ],
  });
  for (const [key, cf] of [
    ["ten", { [KEYS.seats]: 10, [KEYS.tier]: "gold" }],
    ["nine", { [KEYS.seats]: 9, [KEYS.tier]: "bronze" }],
    ["none", {}],
  ] as const) {
    const p = await createProblem({ title: `${P}${key}` }, actor);
    ids[key] = p.id;
    await db.problem.update({ where: { id: p.id }, data: { customFields: cf } });
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a list's additional fields", () => {
  it("are the module's active ones, in Setup's order", async () => {
    const defs = (await listFieldDefs("problems")).filter((d) => d.key.startsWith("intp215_"));
    expect(defs.map((d) => d.key)).toEqual([KEYS.seats, KEYS.tier]);
    expect(await listFieldDefs("contracts")).toEqual([]);
  });

  it("can be chosen as columns, kept for the person", async () => {
    const extra = fieldColumns(await listFieldDefs("problems"));
    await saveListColumns(techId, "problems", ["status", `cf.${KEYS.tier}`, `cf.${KEYS.gone}`], extra);
    expect((await listColumnsFor(techId, "problems", extra)).map((c) => c.key)).toEqual(["status", `cf.${KEYS.tier}`]);
  });

  it("sort the records, empty last whichever way, keeping the list's filter", async () => {
    const [seats, tier] = [(await listFieldDefs("problems")).find((d) => d.key === KEYS.seats)!, (await listFieldDefs("problems")).find((d) => d.key === KEYS.tier)!];
    expect(named(await fieldSortIds("problems", mine, seats, "asc"))).toEqual(["nine", "ten", "none"]);
    expect(named(await fieldSortIds("problems", mine, seats, "desc"))).toEqual(["ten", "nine", "none"]);
    // By the option's label: Bronze before Gold.
    expect(named(await fieldSortIds("problems", mine, tier, "asc"))).toEqual(["nine", "ten", "none"]);
    expect(named(await fieldSortIds("problems", { AND: [mine, { id: { not: ids.nine } }] }, seats, "asc"))).toEqual(["ten", "none"]);
  });
});
