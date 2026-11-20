// Phase 285: a choice field's form offers its options now; a record holding an option removed from
// the field since had no choice for it, so the next save of the record's form cleared it (or refused
// it, for a value posted back). The form now offers the record's own removed values, and the save
// accepts them for that record only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createProblem, updateProblem } from "@/lib/problems/service";

const MARK = "@p285.int.test";
const P = "INTP285 ";
const TIER = "intp285_tier";
const TAGS = "intp285_tags";
let actor: { id: string; name: string; type: "user" };

async function cleanup() {
  const problems = (await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: problems } }, { actorId: { in: uids } }] } });
  await db.problem.deleteMany({ where: { id: { in: problems } } });
  await db.recordField.deleteMany({ where: { key: { in: [TIER, TAGS] } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P285 Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
  await db.recordField.create({ data: { module: "PROBLEM", key: TIER, label: "INTP285 Tier", type: "SELECT", options: [{ key: "gold", label: "Gold" }, { key: "silver", label: "Silver" }], sortOrder: 9101 } });
  await db.recordField.create({ data: { module: "PROBLEM", key: TAGS, label: "INTP285 Tags", type: "MULTI_SELECT", options: [{ key: "net", label: "Network" }, { key: "fax", label: "Fax" }], sortOrder: 9102 } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const valuesOf = async (id: string) => (await db.problem.findUniqueOrThrow({ where: { id } })).customFields as Record<string, unknown>;

describe("a problem whose choice was removed from its additional field", () => {
  async function raised(title: string) {
    const p = await createProblem({ title: `${P}${title}` }, actor, { custom: { [TIER]: "gold", [TAGS]: ["net", "fax"] } });
    // "Gold" and "Fax" are taken off the fields afterwards.
    await db.recordField.update({ where: { module_key: { module: "PROBLEM", key: TIER } }, data: { options: [{ key: "silver", label: "Silver" }] } });
    await db.recordField.update({ where: { module_key: { module: "PROBLEM", key: TAGS } }, data: { options: [{ key: "net", label: "Network" }] } });
    return p.id;
  }
  const restore = async () => {
    await db.recordField.update({ where: { module_key: { module: "PROBLEM", key: TIER } }, data: { options: [{ key: "gold", label: "Gold" }, { key: "silver", label: "Silver" }] } });
    await db.recordField.update({ where: { module_key: { module: "PROBLEM", key: TAGS } }, data: { options: [{ key: "net", label: "Network" }, { key: "fax", label: "Fax" }] } });
  };

  it("keeps the values when its form posts them back with another change", async () => {
    await restore();
    const id = await raised("kept");
    await updateProblem(id, { title: `${P}kept, renamed` }, actor, { custom: { [TIER]: "gold", [TAGS]: ["net", "fax"] } });
    expect(await valuesOf(id)).toMatchObject({ [TIER]: "gold", [TAGS]: ["net", "fax"] });
  });

  it("replaces them when another choice is made, and refuses a removed value the problem does not hold", async () => {
    await restore();
    const id = await raised("changed");
    await updateProblem(id, {}, actor, { custom: { [TIER]: "silver", [TAGS]: ["net"] } });
    expect(await valuesOf(id)).toMatchObject({ [TIER]: "silver", [TAGS]: ["net"] });
    // "Gold" is no longer held, so it cannot be chosen again.
    await expect(updateProblem(id, {}, actor, { custom: { [TIER]: "gold", [TAGS]: ["net"] } })).rejects.toMatchObject({ fieldErrors: { [`cf.${TIER}`]: ["Choose from the list."] } });
  });
});
