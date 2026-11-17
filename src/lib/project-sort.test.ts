// Phase 211: the project list's sorts and columns as the reference has them.
import { describe, expect, it } from "vitest";
import { chosenColumns, LIST_COLUMN_SETS } from "./list-columns";
import { orderFor, sortKeyOf } from "./list-table";
import { PROJECT_SORTS } from "./projects/list";
import { isProjectComputedSort, PROJECT_COMPUTED_SORTS, projectActualFigures, projectSortValue, sortedProjectIds, type ProjectSortRow } from "./projects/sort";

const row = (id: string, number: number, extra: Partial<ProjectSortRow> = {}): ProjectSortRow => ({ id, number, ...extra });
const figures = (percent: number, hours: number | null = null, cost: number | null = null) => ({ percent, hours, cost });

describe("the project list's sort columns", () => {
  it("offer the reference's columns, with ours kept", () => {
    const labels = Object.values(PROJECT_SORTS).map((c) => c.label);
    for (const label of [
      "Project template",
      "% completed",
      "Project ID",
      "Title",
      "Actual hours",
      "Actual end",
      "Actual start",
      "Department",
      "Project manager",
      "Project type",
      "Created time",
      "Project code",
      "Priority",
      "Created by",
      "Schedule end",
      "Site",
      "Actual cost",
      "Project requester",
      "Estimated cost",
      "Estimated hours",
      "Projected end",
      "Status",
      "Schedule start",
      "Updated time",
    ])
      expect(labels).toContain(label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("are each either worked out per project or a field the database sorts", () => {
    for (const key of PROJECT_COMPUTED_SORTS) expect(sortKeyOf(PROJECT_SORTS, key)).toBe(key);
    const byDatabase = Object.keys(PROJECT_SORTS).filter((k) => !isProjectComputedSort(k));
    expect(byDatabase).toEqual(["number", "title", "code", "scheduleStart", "scheduleEnd", "actualStart", "actualEnd", "projectedEnd", "estimatedHours", "estimatedCost", "created", "updated", "status"]);
    expect(orderFor(PROJECT_SORTS.status, "asc")).toEqual([{ status: { name: "asc" } }, { number: "desc" }]);
    expect(isProjectComputedSort("toString")).toBe(false);
  });
});

describe("a project's figures and sort value", () => {
  it("take actual hours and cost from the time logged, the cost worked out at closure first", () => {
    expect(projectActualFigures({ actualCost: null }, undefined)).toEqual({ hours: null, cost: null });
    expect(projectActualFigures({ actualCost: null }, { entries: 2, minutes: 95, cost: 40.5 })).toEqual({ hours: 1.6, cost: 40.5 });
    expect(projectActualFigures({ actualCost: { toString: () => "70.00" } }, { entries: 1, minutes: 60, cost: 12 })).toEqual({ hours: 1, cost: 70 });
    expect(projectActualFigures({ actualCost: { toString: () => "5" } }, undefined)).toEqual({ hours: null, cost: 5 });
  });

  it("is a figure, a name, the creator or the priority's place", () => {
    expect(projectSortValue("percent", row("a", 1, { figures: figures(40) }))).toBe(40);
    expect(projectSortValue("actualHours", row("a", 1, { figures: figures(0, null, 3) }))).toBeNull();
    expect(projectSortValue("actualCost", row("a", 1, { figures: figures(0, null, 3) }))).toBe(3);
    expect(projectSortValue("owner", row("a", 1, { owner: { name: " Ann " } }))).toBe("Ann");
    expect(projectSortValue("createdBy", row("a", 1, { creator: null }))).toBeNull();
    expect(projectSortValue("createdBy", row("a", 1, { creator: "Bob" }))).toBe("Bob");
    expect(projectSortValue("priority", row("a", 1, { priorityId: "p2" }), { ranks: new Map([["p2", 3]]) })).toBe(3);
  });
});

describe("sorting projects worked out per project", () => {
  it("go by a figure with nothing logged last both ways, ties newest first", () => {
    const rows = [row("none", 9, { figures: figures(0) }), row("two", 1, { figures: figures(0, 2) }), row("half", 2, { figures: figures(0, 0.5) }), row("two2", 3, { figures: figures(0, 2) })];
    expect(sortedProjectIds("actualHours", "asc", rows)).toEqual(["half", "two2", "two", "none"]);
    expect(sortedProjectIds("actualHours", "desc", rows)).toEqual(["two2", "two", "half", "none"]);
  });

  it("go by % completed, nothing done first going up", () => {
    const rows = [row("a", 1, { figures: figures(100) }), row("b", 2, { figures: figures(0) }), row("c", 3, { figures: figures(35) })];
    expect(sortedProjectIds("percent", "asc", rows)).toEqual(["b", "c", "a"]);
  });
});

describe("the project list's columns", () => {
  it("offer the reference's Actual cost and Actual hours, off until picked", () => {
    const offered = LIST_COLUMN_SETS.projects.columns;
    for (const key of ["actualCost", "actualHours"]) expect(offered.find((c) => c.key === key)?.default).toBe(false);
    expect(chosenColumns("projects", null).map((c) => c.key)).toEqual(["status", "priority", "owner", "code"]);
    expect(chosenColumns("projects", { projects: ["actualHours", "actualCost"] }).map((c) => c.label)).toEqual(["Actual hours", "Actual cost"]);
  });
});
