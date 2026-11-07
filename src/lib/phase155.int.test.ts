// Phase 155: each person's own columns on the contract and maintenance lists, kept per list on
// their user record, without touching anyone else's or their other lists.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { listColumnsFor, saveListColumns } from "@/lib/list-columns-store";

const MARK = "@p155.int.test";
let oneId = "";
let otherId = "";
const keys = (l: { key: string }[]) => l.map((c) => c.key);

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  oneId = (await db.user.create({ data: { email: `one${MARK}`, name: "P155 One", userType: "TECHNICIAN" } })).id;
  otherId = (await db.user.create({ data: { email: `other${MARK}`, name: "P155 Other", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a person's list columns", () => {
  it("starts on the list's defaults", async () => {
    expect(keys(await listColumnsFor(oneId, "contracts"))).toEqual(["activeFrom", "activeTill", "status", "vendor"]);
  });

  it("saves the choice for that person and that list alone, leaving out what the list does not offer", async () => {
    await saveListColumns(oneId, "contracts", ["vendor", "value", "changeType"]);
    expect(keys(await listColumnsFor(oneId, "contracts"))).toEqual(["vendor", "value"]);
    expect(keys(await listColumnsFor(otherId, "contracts"))).toEqual(["activeFrom", "activeTill", "status", "vendor"]);
    expect(keys(await listColumnsFor(oneId, "maintenance.requests"))).toEqual(["created", "schedule", "next", "state"]);
  });

  it("keeps each maintenance module on its own", async () => {
    await saveListColumns(oneId, "maintenance.tasks", ["runs"]);
    await saveListColumns(oneId, "maintenance.changes", ["changeType"]);
    expect(keys(await listColumnsFor(oneId, "maintenance.tasks"))).toEqual(["runs"]);
    expect(keys(await listColumnsFor(oneId, "maintenance.changes"))).toEqual(["changeType"]);
    expect(keys(await listColumnsFor(oneId, "contracts"))).toEqual(["vendor", "value"]);
  });

  it("can show none of the optional columns, and goes back to the defaults on reset", async () => {
    await saveListColumns(oneId, "contracts", []);
    expect(await listColumnsFor(oneId, "contracts")).toEqual([]);
    await saveListColumns(oneId, "contracts", null);
    expect(keys(await listColumnsFor(oneId, "contracts"))).toEqual(["activeFrom", "activeTill", "status", "vendor"]);
    expect(keys(await listColumnsFor(oneId, "maintenance.tasks"))).toEqual(["runs"]);
  });
});
