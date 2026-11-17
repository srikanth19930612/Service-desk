// Phase 217: a project's Tasks tab sorts by task template, and by a task's additional field.
import { describe, expect, it } from "vitest";
import { sortItemsByField, type ListFieldDef } from "./list-fields";
import { sortTasks, type BoardTask } from "./projects/board";
import { TASK_SORT_COLUMNS, taskListSort } from "./projects/task-list";

const task = (id: string, sortOrder: number, extra: Partial<BoardTask> = {}): BoardTask => ({
  id,
  title: id,
  ownerId: null,
  milestoneId: null,
  priorityId: null,
  status: "OPEN",
  percent: 0,
  sortOrder,
  startDate: null,
  dueDate: null,
  actualStart: null,
  actualEnd: null,
  additionalCost: null,
  createdAt: new Date("2031-01-01T00:00:00Z"),
  ...extra,
});

describe("the Tasks tab's task template sort", () => {
  it("is offered and read from the address", () => {
    expect(TASK_SORT_COLUMNS.template.label).toBe("Task template");
    expect(taskListSort("template")).toBe("template");
  });

  it("goes by the template's name, tasks without one last", () => {
    const tasks = [task("none", 0), task("b", 1, { template: { name: "Paint" } }), task("a", 2, { template: { name: "audit" } })];
    expect(sortTasks(tasks, "template").map((t) => t.id)).toEqual(["a", "b", "none"]);
    expect(sortTasks(tasks, "template", true).map((t) => t.id)).toEqual(["b", "a", "none"]);
  });
});

describe("tasks in a field's order", () => {
  const crew: ListFieldDef = { key: "crew", label: "Crew", type: "TEXT", options: [] };
  const items = [
    { id: "none", sortOrder: 0, customFields: {} },
    { id: "zulu", sortOrder: 1, customFields: { crew: "Zulu" } },
    { id: "alpha", sortOrder: 2, customFields: { crew: "alpha" } },
    { id: "alpha2", sortOrder: 3, customFields: { crew: "Alpha" } },
  ];
  const tie = (a: { sortOrder: number }, b: { sortOrder: number }) => a.sortOrder - b.sortOrder;

  it("go by the words shown, case aside, empty last whichever way, ties in the tab's order", () => {
    expect(sortItemsByField(crew, "asc", items, tie).map((i) => i.id)).toEqual(["alpha", "alpha2", "zulu", "none"]);
    expect(sortItemsByField(crew, "desc", items, tie).map((i) => i.id)).toEqual(["zulu", "alpha", "alpha2", "none"]);
  });
});
