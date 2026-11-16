// Phase 182: Close, Pick up, Assign owner, Assign milestone and Delete on the tasks selected on a
// project's Tasks tab. Each task goes through the same code as its own page and the task board
// (closure rules, the project's rules, notices, history, its files on delete), within the
// person's project role; tasks of another project or that the role does not show are left out.
// Server only.
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { LIVE_TASK } from "./trash";
import { closeTask, deleteTaskFromPage, pickUpTask, setProjectTaskMilestone, TaskActionError } from "@/lib/tasks/operations";
import { moveBoardTask } from "./board-move";
import { ProjectError, projectAccess, seesTask } from "./service";
import { NOBODY, taskBulkMessage, type TaskOp } from "./task-list";

/** Tasks one action takes at most (a page shows up to 100). */
export const MAX_BULK_TASKS = 500;

export async function bulkProjectTasks(user: CurrentUser, projectId: string, rawIds: string[], op: TaskOp, value: string | null): Promise<{ ok?: true; message?: string; error?: string }> {
  const ids = [...new Set(rawIds.filter(Boolean))].slice(0, MAX_BULK_TASKS);
  if (!ids.length) return { error: "Select at least one task." };
  const access = await projectAccess(user, projectId);
  if (!access || !(op === "delete" ? access.tasks.delete : access.tasks.edit)) return { error: op === "delete" ? "You cannot delete these tasks." : "You cannot change these tasks." };
  if ((op === "owner" || op === "milestone") && !value) return { error: op === "owner" ? "Choose the new owner." : "Choose the milestone." };
  // Picking up makes the task the person's own: only members of the project own its tasks.
  if (op === "pickup" && !(await db.projectMember.findFirst({ where: { projectId, userId: user.id, isActive: true }, select: { userId: true } }))) {
    return { error: "Only active members of the project can pick up its tasks." };
  }
  const rows = await db.projectTask.findMany({ where: { id: { in: ids }, projectId, ...LIVE_TASK }, select: { id: true, ownerId: true, status: true, milestone: { select: { ownerId: true } } } });
  let done = 0;
  // Closing a closed task, or picking up one's own, changes nothing and is not counted either way.
  let nothingToDo = 0;
  let reason: string | undefined;
  // In the order selected (the tab's order).
  let pending = rows.filter((r) => seesTask(access, user.id, r)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  pending = pending.filter((t) => {
    const noop = (op === "close" && t.status === "COMPLETED") || (op === "pickup" && t.ownerId === user.id);
    if (noop) nothingToDo++;
    return !noop;
  });
  // Close goes round again while it gets somewhere: a task selected before one it waits on (Phase 183)
  // closes once that one has, so a whole chain closes in any order.
  while (pending.length) {
    const refused: typeof pending = [];
    reason = undefined;
    for (const t of pending) {
      try {
        if (op === "close") await closeTask(user, "project", t.id);
        else if (op === "pickup") await pickUpTask(user, "project", t.id);
        else if (op === "owner") await moveBoardTask(user, projectId, t.id, "owner", value);
        else if (op === "milestone") await setProjectTaskMilestone(user, t.id, value === NOBODY ? null : value);
        else await deleteTaskFromPage(user, "project", t.id);
        done++;
      } catch (err) {
        if (!(err instanceof ProjectError) && !(err instanceof TaskActionError)) throw err;
        refused.push(t);
        reason ??= err instanceof ProjectError ? (Object.values(err.fieldErrors ?? {})[0]?.[0] ?? err.message) : err.message;
      }
    }
    if (op !== "close" || refused.length === pending.length) break;
    pending = refused;
  }
  const skipped = ids.length - nothingToDo - done;
  if (!done && !skipped) return { ok: true, message: op === "close" ? "The selected tasks are already closed." : "The selected tasks are already yours." };
  const message = taskBulkMessage(op, done, skipped, reason);
  return done ? { ok: true, message } : { error: message };
}
