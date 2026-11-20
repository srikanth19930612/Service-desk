// Phase 235: who is timing a project's tasks (their running worklog timers), for the Tasks tab's
// Worklog timer column and sort. Server only.
import { db } from "@/lib/db";

/** By task id, the people whose timer runs on it (none listed for tasks nobody is timing). */
export async function projectTaskTimers(taskIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!taskIds.length) return out;
  const running = await db.taskTimer.findMany({ where: { kind: "project", taskId: { in: taskIds } }, select: { taskId: true, userId: true } });
  for (const r of running) out.set(r.taskId, [...(out.get(r.taskId) ?? []), r.userId]);
  return out;
}
