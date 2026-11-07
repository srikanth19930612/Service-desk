import { describe, expect, it } from "vitest";
import { chosenColumns, columnsOf, isColumnList, LIST_COLUMN_SETS, withColumns } from "./list-columns";

const keys = (l: { key: string }[]) => l.map((c) => c.key);

describe("list columns", () => {
  it("shows what each list showed before when nothing was chosen", () => {
    expect(keys(chosenColumns("contracts", null))).toEqual(["activeFrom", "activeTill", "status", "vendor"]);
    expect(keys(chosenColumns("maintenance.requests", {}))).toEqual(["created", "schedule", "next", "state"]);
    expect(keys(chosenColumns("maintenance.changes", undefined))).toEqual(["schedule", "next", "state", "created", "technician", "priority", "changeType"]);
    expect(keys(chosenColumns("maintenance.tasks", "nonsense"))).toEqual(["schedule", "next", "state", "priority", "technician", "group"]);
  });

  it("keeps the list's order whatever order the choice is in, and ignores keys no longer offered", () => {
    expect(keys(chosenColumns("contracts", { contracts: ["value", "gone", "activeFrom"] }))).toEqual(["activeFrom", "value"]);
  });

  it("allows choosing no column at all", () => {
    expect(chosenColumns("contracts", { contracts: [] })).toEqual([]);
  });

  it("names a column after the module it is on", () => {
    const label = (list: "maintenance.changes" | "maintenance.tasks" | "maintenance.requests") => columnsOf(list).find((c) => c.key === "technician")?.label;
    expect([label("maintenance.changes"), label("maintenance.tasks"), label("maintenance.requests")]).toEqual(["Change Owner", "Owner", "Technician"]);
  });

  it("changes one list only, keeping the others, and forgets a list on reset", () => {
    const saved = { contracts: ["value"], "maintenance.tasks": ["runs"] };
    expect(withColumns(saved, "contracts", ["owner", "not a column"])).toEqual({ contracts: ["owner"], "maintenance.tasks": ["runs"] });
    expect(withColumns(saved, "contracts", null)).toEqual({ "maintenance.tasks": ["runs"] });
    expect(withColumns(null, "contracts", [])).toEqual({ contracts: [] });
  });

  it("drops lists that no longer exist and values that are not choices from what is stored", () => {
    expect(withColumns({ gone: ["a"], contracts: "x", "maintenance.tasks": ["runs", 3] }, "maintenance.changes", ["runs"])).toEqual({ "maintenance.tasks": ["runs"], "maintenance.changes": ["runs"] });
  });

  it("knows its lists, and nothing inherited from Object", () => {
    expect(Object.keys(LIST_COLUMN_SETS).every(isColumnList)).toBe(true);
    expect(["constructor", "toString", "", 3, null].some(isColumnList)).toBe(false);
  });

  it("has no column twice on any list", () => {
    for (const list of Object.keys(LIST_COLUMN_SETS) as (keyof typeof LIST_COLUMN_SETS)[]) {
      const k = keys(columnsOf(list));
      expect(new Set(k).size).toBe(k.length);
    }
  });
});
