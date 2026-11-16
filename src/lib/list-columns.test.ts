import { describe, expect, it } from "vitest";
import { chooserColumns, chosenColumns, columnsOf, isColumnList, LIST_COLUMN_SETS, withColumns } from "./list-columns";

const keys = (l: { key: string }[]) => l.map((c) => c.key);

describe("list columns", () => {
  it("shows what each list showed before when nothing was chosen", () => {
    expect(keys(chosenColumns("contracts", null))).toEqual(["activeFrom", "activeTill", "status", "vendor"]);
    expect(keys(chosenColumns("maintenance.requests", {}))).toEqual(["created", "schedule", "next", "state"]);
    expect(keys(chosenColumns("maintenance.changes", undefined))).toEqual(["schedule", "next", "state", "created", "technician", "priority", "changeType"]);
    expect(keys(chosenColumns("maintenance.tasks", "nonsense"))).toEqual(["schedule", "next", "state", "priority", "technician", "group"]);
  });

  it("keeps the order the person put the columns in, and ignores keys no longer offered or given twice", () => {
    expect(keys(chosenColumns("contracts", { contracts: ["value", "gone", "activeFrom", "value"] }))).toEqual(["value", "activeFrom"]);
  });

  it("offers Activities the reference's details, Status and Priority shown at first", () => {
    expect(columnsOf("activities").map((c) => c.label)).toEqual(["Status", "Priority", "Group", "Owner/Technician", "Scheduled End Time", "Scheduled Start Time", "Site"]);
    expect(keys(chosenColumns("activities", null))).toEqual(["status", "priority"]);
  });

  it("lists the chosen columns first in the chooser, in their order, then the rest", () => {
    const shown = chosenColumns("activities", { activities: ["owner", "status"] });
    expect(keys(chooserColumns("activities", shown))).toEqual(["owner", "status", "priority", "group", "scheduledEnd", "scheduledStart", "site"]);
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
    expect(withColumns(saved, "contracts", ["value", "owner", "value"])).toEqual({ contracts: ["value", "owner"], "maintenance.tasks": ["runs"] });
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

  it("offers a project's milestones the reference's columns, the Phase 176 ones on by default (Phase 191)", () => {
    expect(keys(chosenColumns("projectMilestones", null))).toEqual(["owner", "scheduleEnd", "tasks"]);
    expect(columnsOf("projectMilestones").map((c) => c.label)).toEqual([
      "Owned by",
      "Schedule end",
      "Tasks",
      "Actual end",
      "Actual hours",
      "Actual start",
      "Created by",
      "Created time",
      "Estimated hours",
      "Milestone order",
      "Projected end",
      "Schedule start",
    ]);
    expect(keys(chosenColumns("projectMilestones", { projectMilestones: ["order", "createdBy", "nonsense"] }))).toEqual(["order", "createdBy"]);
  });

  it("has no column twice on any list", () => {
    for (const list of Object.keys(LIST_COLUMN_SETS) as (keyof typeof LIST_COLUMN_SETS)[]) {
      const k = keys(columnsOf(list));
      expect(new Set(k).size).toBe(k.length);
    }
  });
});
