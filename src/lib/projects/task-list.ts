// Phase 182: a project's Tasks tab as the reference has it: the views (all tasks, mine, my
// pending, my completed, one milestone's, from the task board), the Template view's cards and
// the List view's columns, the Table settings' sort and page size, and Close, Pick up, Assign
// owner, Assign milestone and Delete on the selected tasks. Pure.
import type { SortColumn } from "@/lib/list-table";
import { BOARD_SORTS, type TaskSort } from "./board";

/** The List view's sorts, the reference's that have a field here; none chosen keeps the tab's own order. */
export const TASK_SORT_COLUMNS = Object.fromEntries(
  [
    ...BOARD_SORTS.filter((s) => s.value !== "order"),
    { value: "status", label: "Status" },
    { value: "taskType", label: "Task type" },
    // Phase 217: Phase 182 left the reference's Task template sort out.
    { value: "template", label: "Task template" },
    // Phase 235: and its WorkLog Timer sort.
    { value: "worklogTimer", label: "Worklog timer" },
  ].map((s) => [s.value, { label: s.label, field: s.value, nullable: true }]),
) as Record<Exclude<TaskSort, "order">, SortColumn>;

/** A sort from the address, or null for the tab's own order (scheduled start, then task order). */
export const taskListSort = (v: unknown): Exclude<TaskSort, "order"> | null => (typeof v === "string" && Object.hasOwn(TASK_SORT_COLUMNS, v) ? (v as Exclude<TaskSort, "order">) : null);

/** The tab's layouts: the Template view's cards (the default), the List view and the board. */
export type TaskLayout = "cards" | "table" | "board";
export const taskLayout = (v: unknown): TaskLayout => (v === "table" || v === "board" ? v : "cards");

/** The page asked for, kept between 1 and the last page. */
export function taskPage(raw: unknown, total: number, size: number) {
  const n = typeof raw === "string" && /^\d{1,4}$/.test(raw) ? Number(raw) : 1;
  return Math.min(Math.max(1, n), Math.max(1, Math.ceil(total / size)));
}

/** The bulk actions of the tab, as the toolbar names them. */
export const TASK_OPS = ["close", "pickup", "owner", "milestone", "delete"] as const;
export type TaskOp = (typeof TASK_OPS)[number];
export const isTaskOp = (v: unknown): v is TaskOp => typeof v === "string" && (TASK_OPS as readonly string[]).includes(v);

const DONE_WORD: Record<TaskOp, string> = { close: "closed", pickup: "picked up", owner: "assigned", milestone: "moved", delete: "deleted" };

/** "2 task(s) closed. 1 could not be closed: This task is complete ..." */
export function taskBulkMessage(op: TaskOp, done: number, skipped: number, reason?: string) {
  const word = DONE_WORD[op];
  const rest = skipped ? ` ${skipped} could not be ${word}${reason ? `: ${reason}` : "."}` : "";
  return `${done} task(s) ${word}.${rest}`;
}

/** "Unassigned" in the Assign owner and Assign milestone menus. */
export const NOBODY = "none";
