// Task order on a record's Tasks tab (requests, problems, changes and releases): move a task
// up or down. Tasks added by hand often share one sort position, so the record's tasks (a
// change's or release's of the same stage) are numbered 0..n first, in the order the tab
// shows them, and then two neighbours swap.
// Project tasks run in date order on their own tab and are not reordered here.
//
// Callers check the person may change the record's tasks.
import { db } from "@/lib/db";
import { LIVE_TASK } from "@/lib/projects/trash";

export type OrderedKind = "request" | "problem" | "change" | "release";

type Placed = { id: string; requestId?: string; projectId?: string; problemId?: string | null; changeId?: string | null; releaseId?: string | null; stage?: string | null };

/**
 * Phase 187: a task's Task order, its place among its record's tasks (1 is the first), in the
 * order the record keeps them: a request's tasks, a change's or release's tasks of the same
 * stage, a project's tasks by their task order (the task board's "Task order"). Null when gone.
 */
export async function taskPosition(kind: "request" | "work" | "project", task: Placed) {
  const order = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }, { id: "asc" as const }];
  const select = { id: true };
  const rows =
    kind === "request"
      ? await db.requestTask.findMany({ where: { requestId: task.requestId }, orderBy: order, select })
      : kind === "project"
        ? await db.projectTask.findMany({ where: { projectId: task.projectId, ...LIVE_TASK }, orderBy: order, select })
        : await db.workTask.findMany({
            where: { ...(task.problemId ? { problemId: task.problemId } : task.changeId ? { changeId: task.changeId } : { releaseId: task.releaseId }), stage: task.stage ?? null },
            orderBy: order,
            select,
          });
  const at = rows.findIndex((r) => r.id === task.id);
  return at < 0 ? null : { position: at + 1, of: rows.length };
}

/** Moves a task one place up or down among its record's tasks; false when it cannot move. */
export async function moveTask(kind: OrderedKind, recordId: string, taskId: string, direction: "up" | "down") {
  return db.$transaction(async (tx) => {
    const owner = kind === "problem" ? { problemId: recordId } : kind === "change" ? { changeId: recordId } : { releaseId: recordId };
    // A change or release lists its tasks per stage: a task moves among its own stage's tasks.
    const stage = kind === "request" ? undefined : (await tx.workTask.findFirst({ where: { id: taskId, ...owner }, select: { stage: true } }))?.stage;
    const tasks =
      kind === "request"
        ? await tx.requestTask.findMany({ where: { requestId: recordId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } })
        : await tx.workTask.findMany({ where: { ...owner, stage: stage ?? null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } });
    const at = tasks.findIndex((t) => t.id === taskId);
    const to = direction === "up" ? at - 1 : at + 1;
    if (at < 0 || to < 0 || to >= tasks.length) return false;
    [tasks[at], tasks[to]] = [tasks[to], tasks[at]];
    for (const [i, t] of tasks.entries()) {
      if (kind === "request") await tx.requestTask.update({ where: { id: t.id }, data: { sortOrder: i } });
      else await tx.workTask.update({ where: { id: t.id }, data: { sortOrder: i } });
    }
    return true;
  });
}
