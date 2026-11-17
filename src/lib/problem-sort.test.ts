// Phase 210: the problem list's sorts and columns as the reference has them.
import { describe, expect, it } from "vitest";
import { chosenColumns, LIST_COLUMN_SETS } from "./list-columns";
import { sortKeyOf } from "./list-table";
import { PROBLEM_SORTS } from "./problems/list";
import { isProblemComputedSort, PROBLEM_COMPUTED_SORTS, problemSortValue, sortedProblemIds, type ProblemSortRow } from "./problems/sort";

const row = (id: string, number: number, extra: Partial<ProblemSortRow> = {}): ProblemSortRow => ({ id, number, ...extra });

describe("the problem list's sort columns", () => {
  it("offer the reference's columns that have a field here, with ours kept", () => {
    const labels = Object.values(PROBLEM_SORTS).map((c) => c.label);
    for (const label of [
      "Template",
      "Updated date",
      "Problem ID",
      "Title",
      "Life cycle",
      "Urgency",
      "Reported by",
      "Group",
      "Created date",
      "Item",
      "Approval status",
      "Impact",
      "Technician",
      "Closed date",
      "Priority",
      "Due by date",
      "Site",
      "Category",
      "Sub category",
      "Status",
      "Closure code",
      "Resolved date",
    ])
      expect(labels).toContain(label);
    // Problems have no workflow or reported date here.
    for (const label of ["Workflow", "Reported date"]) expect(labels).not.toContain(label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("are each either worked out per problem or a field the database sorts", () => {
    for (const key of PROBLEM_COMPUTED_SORTS) expect(sortKeyOf(PROBLEM_SORTS, key)).toBe(key);
    const byDatabase = Object.keys(PROBLEM_SORTS).filter((k) => !isProblemComputedSort(k));
    expect(byDatabase).toEqual(["number", "title", "created", "updated", "due", "resolved", "closed"]);
    expect(isProblemComputedSort("toString")).toBe(false);
  });
});

describe("a problem's sort value", () => {
  it("is a trimmed name, or nothing", () => {
    expect(problemSortValue("technician", row("a", 1, { technician: { name: " Ann " } }))).toBe("Ann");
    expect(problemSortValue("reportedBy", row("a", 1, { reportedBy: null }))).toBeNull();
    expect(problemSortValue("lifeCycle", row("a", 1, { lifeCycle: { name: "Standard" } }))).toBe("Standard");
  });

  it("is the words the list shows for status and approval status", () => {
    expect(problemSortValue("status", row("a", 1, { status: "IN_PROGRESS" }))).toBe("In progress");
    expect(problemSortValue("approval", row("a", 1, { approvalStatus: "NOT_CONFIGURED" }))).toBe("Not configured");
    expect(problemSortValue("approval", row("a", 1, { approvalStatus: "PENDING" }))).toBe("Pending approval");
  });

  it("puts a ranked pick list in its Setup order", () => {
    const ranks = new Map([
      ["u-high", 0],
      ["u-low", 1],
    ]);
    expect(problemSortValue("urgency", row("a", 1, { urgencyId: "u-low" }), { ranks })).toBe(1);
    expect(problemSortValue("impact", row("a", 1, { impactId: null }), { ranks })).toBeNull();
  });
});

describe("sorting problems worked out per problem", () => {
  it("go by status words both ways, ties newest first", () => {
    const rows = [row("p", 1, { status: "PENDING" }), row("o", 2, { status: "OPEN" }), row("c", 3, { status: "CLOSED" }), row("o2", 4, { status: "OPEN" })];
    expect(sortedProblemIds("status", "asc", rows)).toEqual(["c", "o2", "o", "p"]);
    expect(sortedProblemIds("status", "desc", rows)).toEqual(["p", "o2", "o", "c"]);
  });

  it("put problems without a technician last whichever way", () => {
    const rows = [row("n", 9, { technician: null }), row("b", 1, { technician: { name: "Bob" } }), row("a", 2, { technician: { name: "ann" } })];
    expect(sortedProblemIds("technician", "asc", rows)).toEqual(["a", "b", "n"]);
    expect(sortedProblemIds("technician", "desc", rows)).toEqual(["b", "a", "n"]);
  });
});

describe("the problem list's columns", () => {
  it("offer the reference's Changes, Requests and Tasks, off until picked", () => {
    const offered = LIST_COLUMN_SETS.problems.columns;
    for (const key of ["changes", "requests", "tasks"]) expect(offered.find((c) => c.key === key)?.default).toBe(false);
    expect(chosenColumns("problems", null).map((c) => c.key)).toEqual(["reportedBy", "technician", "category", "priority", "status"]);
    expect(chosenColumns("problems", { problems: ["tasks", "changes"] }).map((c) => c.label)).toEqual(["Tasks", "Changes"]);
  });
});
