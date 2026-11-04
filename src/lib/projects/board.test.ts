import { describe, expect, it } from "vitest";
import { boardColumns, boardGroup, boardSort, boardView, inView, moveInput, sortTasks, UNASSIGNED, type BoardTask } from "./board";

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const task = (over: Partial<BoardTask> & { id: string }): BoardTask => ({
  title: over.id,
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
  createdAt: day("2026-11-01"),
  ...over,
});

const tasks = [
  task({ id: "a", sortOrder: 0, ownerId: "me", priorityId: "high", dueDate: day("2026-11-10"), owner: { name: "Me" } }),
  task({ id: "b", sortOrder: 1, ownerId: "me", status: "COMPLETED", percent: 100, milestoneId: "m1", owner: { name: "Me" } }),
  task({ id: "c", sortOrder: 2, ownerId: "you", status: "IN_PROGRESS", percent: 40, dueDate: day("2026-11-05"), owner: { name: "You" } }),
  task({ id: "d", sortOrder: 3, priorityId: "gone", priority: { sortOrder: 9, name: "Lowest" } }),
  task({ id: "e", sortOrder: 4, priorityId: "old", priority: { sortOrder: 8, name: "Ancient" }, ownerId: "left", owner: { name: "Left" } }),
];

describe("the task board", () => {
  it("reads its settings, falling back to the defaults", () => {
    expect([boardGroup("owner"), boardGroup("bogus"), boardSort("due"), boardSort(undefined)]).toEqual(["owner", "priority", "due", "order"]);
    expect([boardView("m:m1", ["m1"]), boardView("m:gone", ["m1"]), boardView("mine_done", [])]).toEqual(["m:m1", "all", "mine_done"]);
  });

  it("shows the tasks of a view", () => {
    const ids = (v: string) => inView(tasks, v, "me").map((t) => t.id);
    expect([ids("all"), ids("mine"), ids("mine_pending"), ids("mine_done"), ids("m:m1")]).toEqual([["a", "b", "c", "d", "e"], ["a", "b"], ["a"], ["b"], ["b"]]);
  });

  it("sorts with empty values last either way", () => {
    expect(sortTasks(tasks, "due").map((t) => t.id)).toEqual(["c", "a", "b", "d", "e"]);
    expect(sortTasks(tasks, "due", true).map((t) => t.id)).toEqual(["a", "c", "b", "d", "e"]);
    expect(sortTasks(tasks, "order", true).map((t) => t.id)).toEqual(["e", "d", "c", "b", "a"]);
  });

  it("puts the tasks in columns, keeping one for a priority no longer offered", () => {
    const priorities = [{ value: "high", label: "High", color: "#f00" }];
    const members = [{ value: "me", label: "Me" }];
    const byPriority = boardColumns(tasks, "priority", { priorities, members });
    expect(byPriority.map((c) => [c.label, c.extra, c.tasks.map((t) => t.id)])).toEqual([
      ["Unassigned", false, ["b", "c"]],
      ["High", false, ["a"]],
      ["Lowest (inactive)", true, ["d"]],
      ["Ancient (inactive)", true, ["e"]],
    ]);
    expect(boardColumns(tasks, "status", { priorities, members }).map((c) => [c.label, c.tasks.length])).toEqual([
      ["Open", 3],
      ["In progress", 1],
      ["Completed", 1],
    ]);
    expect(boardColumns(tasks, "owner", { priorities, members }).map((c) => [c.label, c.extra])).toEqual([
      ["Unassigned", false],
      ["Me", false],
      ["You (not a member)", true],
      ["Left (not a member)", true],
    ]);
  });

  it("turns a move into the one field it changes", () => {
    expect(moveInput("priority", "high", { percent: 0 })).toEqual({ priorityId: "high" });
    expect(moveInput("owner", UNASSIGNED, { percent: 0 })).toEqual({ ownerId: null });
    expect([moveInput("status", "OPEN", { percent: 40 }), moveInput("status", "COMPLETED", { percent: 40 })]).toEqual([{ percent: 0 }, { percent: 100 }]);
    expect([moveInput("status", "IN_PROGRESS", { percent: 40 }), moveInput("status", "IN_PROGRESS", { percent: 100 })]).toEqual([{ percent: 40 }, { percent: 1 }]);
    expect(moveInput("status", "LOST", { percent: 0 })).toBeNull();
  });
});
