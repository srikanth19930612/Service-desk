// Phase 182: the project Tasks tab's sorts, layouts, paging and bulk messages (pure parts).
import { describe, expect, it } from "vitest";
import { sortTasks, type BoardTask } from "./projects/board";
import { isTaskOp, TASK_OPS, TASK_SORT_COLUMNS, taskBulkMessage, taskLayout, taskListSort, taskPage } from "./projects/task-list";

const task = (over: Partial<BoardTask>): BoardTask => ({
  id: over.title ?? "t",
  title: "t",
  ownerId: null,
  milestoneId: null,
  priorityId: null,
  status: "OPEN",
  percent: 0,
  sortOrder: 0,
  startDate: null,
  dueDate: null,
  actualStart: null,
  actualEnd: null,
  additionalCost: null,
  createdAt: new Date("2026-11-01T00:00:00Z"),
  ...over,
});

describe("the Tasks tab's sorts", () => {
  it("offer the reference's columns that have a field here, and none for the tab's own order", () => {
    const keys = Object.keys(TASK_SORT_COLUMNS);
    for (const k of ["title", "due", "start", "percent", "actualStart", "actualEnd", "cost", "created", "priority", "status", "taskType"]) expect(keys).toContain(k);
    expect(keys).not.toContain("order");
    expect(taskListSort("status")).toBe("status");
    expect(taskListSort("order")).toBeNull();
    expect(taskListSort("constructor")).toBeNull();
    expect(taskListSort(["title"])).toBeNull();
  });

  it("sort by who is timing a task, most first or fewest first, none last (Phase 235)", () => {
    expect(TASK_SORT_COLUMNS.worklogTimer.label).toBe("Worklog timer");
    expect(taskListSort("worklogTimer")).toBe("worklogTimer");
    const rows = [task({ title: "none" }), task({ title: "two", timers: ["a", "b"] }), task({ title: "one", timers: ["a"] }), task({ title: "same", timers: ["c", "c"] }), task({ title: "empty", timers: [] })];
    expect(sortTasks(rows, "worklogTimer").map((t) => t.title)).toEqual(["one", "same", "two", "none", "empty"]);
    expect(sortTasks(rows, "worklogTimer", true).map((t) => t.title)).toEqual(["two", "one", "same", "none", "empty"]);
  });

  it("sort by status in its workflow order and by task type, empty ones last either way", () => {
    const rows = [task({ title: "c", status: "COMPLETED" }), task({ title: "o", status: "OPEN" }), task({ title: "h", status: "ON_HOLD" }), task({ title: "p", status: "IN_PROGRESS" })];
    expect(sortTasks(rows, "status").map((t) => t.title)).toEqual(["o", "p", "h", "c"]);
    expect(sortTasks(rows, "status", true).map((t) => t.title)).toEqual(["c", "h", "p", "o"]);
    const typed = [task({ title: "none" }), task({ title: "b", taskType: { name: "Survey" } }), task({ title: "a", taskType: { name: "Install" } })];
    expect(sortTasks(typed, "taskType").map((t) => t.title)).toEqual(["a", "b", "none"]);
    expect(sortTasks(typed, "taskType", true).map((t) => t.title)).toEqual(["b", "a", "none"]);
  });
});

describe("the Tasks tab's layouts and pages", () => {
  it("open on the Template view, with the List view and the board to choose", () => {
    expect(taskLayout(undefined)).toBe("cards");
    expect(taskLayout("table")).toBe("table");
    expect(taskLayout("board")).toBe("board");
    expect(taskLayout("list")).toBe("cards");
  });

  it("keep the page between the first and the last", () => {
    expect(taskPage(undefined, 30, 25)).toBe(1);
    expect(taskPage("2", 30, 25)).toBe(2);
    expect(taskPage("9", 30, 25)).toBe(2);
    expect(taskPage("0", 30, 25)).toBe(1);
    expect(taskPage("x", 30, 25)).toBe(1);
    expect(taskPage("3", 0, 25)).toBe(1);
  });
});

describe("the bulk actions", () => {
  it("are the reference's, by name", () => {
    expect(TASK_OPS).toEqual(["close", "pickup", "owner", "milestone", "delete"]);
    expect(isTaskOp("close")).toBe(true);
    expect(isTaskOp("trigger")).toBe(false);
    expect(isTaskOp(null)).toBe(false);
  });

  it("say how many were done, and why the others were not", () => {
    expect(taskBulkMessage("close", 2, 0)).toBe("2 task(s) closed.");
    expect(taskBulkMessage("milestone", 1, 2, "Choose a milestone of this project.")).toBe("1 task(s) moved. 2 could not be moved: Choose a milestone of this project.");
    expect(taskBulkMessage("pickup", 0, 1)).toBe("0 task(s) picked up. 1 could not be picked up.");
    expect(taskBulkMessage("owner", 3, 0)).toBe("3 task(s) assigned.");
    expect(taskBulkMessage("delete", 1, 0)).toBe("1 task(s) deleted.");
  });
});
