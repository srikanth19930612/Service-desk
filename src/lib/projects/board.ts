// Phase 149: a project's tasks as a board (the reference's Kanban view of a project): columns by
// priority (the default), status or owner, the reference's views (all tasks, mine, my pending,
// my completed, one milestone) and its sort. Moving a card sets that one field through the
// task's own save, so closure rules, restrictions and notices apply as on the task form.
import { TASK_STATUS_LABEL } from "@/lib/activities";

export const BOARD_GROUPS = [
  { value: "priority", label: "Priority" },
  { value: "status", label: "Status" },
  { value: "owner", label: "Owner" },
] as const;
export type BoardGroup = (typeof BOARD_GROUPS)[number]["value"];

export const BOARD_SORTS = [
  { value: "order", label: "Task order" },
  { value: "title", label: "Title" },
  { value: "due", label: "Scheduled end" },
  { value: "start", label: "Scheduled start" },
  { value: "percent", label: "% completed" },
  { value: "actualStart", label: "Actual start" },
  { value: "actualEnd", label: "Actual end" },
  { value: "cost", label: "Additional cost" },
  { value: "created", label: "Created date" },
  { value: "owner", label: "Owner" },
  { value: "priority", label: "Priority" },
] as const;
export type BoardSort = (typeof BOARD_SORTS)[number]["value"];

/** The board's views; a milestone's view is "m:" and its id. */
export const BOARD_VIEWS = [
  { value: "all", label: "All tasks" },
  { value: "mine", label: "My tasks" },
  { value: "mine_pending", label: "My pending tasks" },
  { value: "mine_done", label: "My completed tasks" },
] as const;

/** The statuses a project task takes from its progress, in board order. */
export const BOARD_STATUSES = ["OPEN", "IN_PROGRESS", "COMPLETED"] as const;
export const UNASSIGNED = "none";

const pick = <T extends string>(list: readonly { value: T }[], v: unknown, fallback: NoInfer<T>): T => (list.some((o) => o.value === v) ? (v as T) : fallback);
export const boardGroup = (v: unknown) => pick(BOARD_GROUPS, v, "priority");
export const boardSort = (v: unknown) => pick(BOARD_SORTS, v, "order");
export const boardView = (v: unknown, milestoneIds: string[]) => (typeof v === "string" && v.startsWith("m:") && milestoneIds.includes(v.slice(2)) ? v : pick(BOARD_VIEWS, v, "all"));

export type BoardTask = {
  id: string;
  title: string;
  ownerId: string | null;
  milestoneId: string | null;
  priorityId: string | null;
  status: string;
  percent: number;
  sortOrder: number;
  startDate: Date | null;
  dueDate: Date | null;
  actualStart: Date | null;
  actualEnd: Date | null;
  additionalCost: unknown;
  createdAt: Date;
  owner?: { name: string } | null;
  priority?: { sortOrder: number; name: string } | null;
  taskType?: { name: string } | null;
  /** Phase 217: the task template it was added from (the List view sorts by it). */
  template?: { name: string } | null;
  /** Phase 235: the people whose worklog timer runs on the task (the List view's Worklog timer). */
  timers?: string[];
};

/**
 * Phase 182: the Tasks tab's List view also sorts by status (in its workflow order) and task type;
 * Phase 217: and task template; Phase 235: and Worklog timer (how many are timing it, none last).
 */
export type TaskSort = BoardSort | "status" | "taskType" | "template" | "worklogTimer";
const STATUS_ORDER: Record<string, number> = { OPEN: 0, IN_PROGRESS: 1, ON_HOLD: 2, COMPLETED: 3, CANCELED: 4 };

/** The tasks a view shows. Pure. */
export function inView<T extends BoardTask>(tasks: T[], view: string, userId: string) {
  if (view.startsWith("m:")) return tasks.filter((t) => t.milestoneId === view.slice(2));
  const mine = tasks.filter((t) => t.ownerId === userId);
  if (view === "mine") return mine;
  if (view === "mine_pending") return mine.filter((t) => t.status !== "COMPLETED");
  if (view === "mine_done") return mine.filter((t) => t.status === "COMPLETED");
  return tasks;
}

/** Sorted by `sort`; empty values last either way. Pure. */
export function sortTasks<T extends BoardTask>(tasks: T[], sort: TaskSort, desc = false) {
  const value = (t: T): number | string | null => {
    switch (sort) {
      case "status":
        return STATUS_ORDER[t.status] ?? 9;
      case "taskType":
        return t.taskType?.name.toLowerCase() ?? null;
      case "template":
        return t.template?.name.toLowerCase() ?? null;
      case "worklogTimer":
        return t.timers?.length ? new Set(t.timers).size : null;
      case "title":
        return t.title.toLowerCase();
      case "due":
        return t.dueDate?.getTime() ?? null;
      case "start":
        return t.startDate?.getTime() ?? null;
      case "percent":
        return t.percent;
      case "actualStart":
        return t.actualStart?.getTime() ?? null;
      case "actualEnd":
        return t.actualEnd?.getTime() ?? null;
      case "cost":
        return t.additionalCost == null ? null : Number(t.additionalCost);
      case "created":
        return t.createdAt.getTime();
      case "owner":
        return t.owner?.name.toLowerCase() ?? null;
      case "priority":
        return t.priority?.sortOrder ?? null;
      default:
        return t.sortOrder;
    }
  };
  return [...tasks].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x === y) return a.sortOrder - b.sortOrder;
    if (x === null) return 1;
    if (y === null) return -1;
    return (x < y ? -1 : 1) * (desc ? -1 : 1);
  });
}

export type BoardChoice = { value: string; label: string; color?: string | null };

/**
 * The columns of a grouping: "Unassigned" first for priority and owner, then each choice. A task
 * whose priority is no longer active, or whose owner left the project, gets a column of its own
 * (`extra`): shown, but not offered as a place to move to. Pure.
 */
export function boardColumns<T extends BoardTask>(tasks: T[], group: BoardGroup, choices: { priorities: BoardChoice[]; members: BoardChoice[] }) {
  const keyOf = (t: T) => (group === "priority" ? (t.priorityId ?? UNASSIGNED) : group === "owner" ? (t.ownerId ?? UNASSIGNED) : t.status);
  const columns: BoardChoice[] =
    group === "status" ? BOARD_STATUSES.map((s) => ({ value: s, label: TASK_STATUS_LABEL[s] })) : [{ value: UNASSIGNED, label: "Unassigned" }, ...(group === "priority" ? choices.priorities : choices.members)];
  const extra: BoardChoice[] = [];
  for (const t of tasks) {
    const k = keyOf(t);
    if (![...columns, ...extra].some((c) => c.value === k)) {
      extra.push({ value: k, label: group === "owner" ? `${t.owner?.name ?? "Someone"} (not a member)` : `${t.priority?.name ?? "A priority"} (inactive)` });
    }
  }
  return [...columns.map((c) => ({ ...c, extra: false })), ...extra.map((c) => ({ ...c, extra: true }))].map((c) => ({ ...c, tasks: tasks.filter((t) => keyOf(t) === c.value) }));
}

/**
 * What moving a task to a column changes: its priority, its owner, or its progress (Open is
 * 0 %, Completed 100 %, In progress keeps a progress between, else 1 %). Null for a column the
 * grouping does not have. Pure.
 */
export function moveInput(group: BoardGroup, value: string, task: { percent: number }) {
  if (group === "priority") return { priorityId: value === UNASSIGNED ? null : value };
  if (group === "owner") return { ownerId: value === UNASSIGNED ? null : value };
  if (value === "OPEN") return { percent: 0 };
  if (value === "COMPLETED") return { percent: 100 };
  if (value === "IN_PROGRESS") return { percent: task.percent > 0 && task.percent < 100 ? task.percent : 1 };
  return null;
}
