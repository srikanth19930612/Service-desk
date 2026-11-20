// Phase 291: the condition editor's lists carry the values stored conditions already name, marked
// "(inactive)" when switched off, so they show and stay picked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { unlistedChoices, withChosenValues } from "@/lib/requests/criteria-chosen";
import { loadRequestOptions } from "@/lib/requests/options";

const P = "INTP291 ";

async function cleanup() {
  await db.category.deleteMany({ where: { name: { startsWith: P } } });
  await db.priority.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(cleanup);
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("values a condition names that its list no longer offers", () => {
  it("are found per list, ignoring listed values, text fields and additional fields", () => {
    const options = { category: [{ value: "c1", label: "Hardware" }] };
    const missing = unlistedChoices(options, [
      {
        match: "any",
        conditions: [
          { field: "categoryId", operator: "is", value: ["c1", "c2"] },
          { field: "priorityId", operator: "isNot", value: ["p9"] },
          { field: "subject", operator: "contains", value: "c3" },
          { field: "cf.os", operator: "is", value: ["gone"] },
          { field: "groupId", operator: "isEmpty" },
        ],
      },
      null,
      { match: "all", conditions: [{ field: "categoryId", operator: "is", value: ["c2", "c4"] }] },
    ]);
    expect(missing).toEqual({ category: ["c2", "c4"], priority: ["p9"] });
  });

  it("are added at the end of their lists, marked when switched off", async () => {
    const off = await db.category.create({ data: { name: `${P}old category`, isActive: false } });
    const pri = await db.priority.create({ data: { name: `${P}old priority`, isActive: false } });
    const options = await loadRequestOptions();
    const out = await withChosenValues(options, {
      match: "all",
      conditions: [
        { field: "categoryId", operator: "is", value: [off.id, "no-such-id"] },
        { field: "priorityId", operator: "is", value: [pri.id] },
      ],
    });
    expect(out.category.at(-1)).toEqual({ value: off.id, label: `${P}old category (inactive)` });
    expect(out.category).toHaveLength(options.category.length + 1);
    expect(out.priority.at(-1)).toEqual({ value: pri.id, label: `${P}old priority (inactive)` });
    // Lists no condition needs are passed through untouched.
    expect(out.site).toBe(options.site);
    expect(await withChosenValues(options, null, { match: "all", conditions: [] })).toBe(options);
  });
});
