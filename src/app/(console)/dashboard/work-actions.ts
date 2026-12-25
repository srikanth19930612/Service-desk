"use server";

// Phase 437: the Activities dashboard's task list: reading a view of it, and Pick up and Close for
// the tasks ticked. Each task goes through its own action (the task page's, the activity's), which
// checks the person's rights and the closure rules again.
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { ActivityError, updateActivity } from "@/lib/activities";
import { isTaskView, taskOf } from "@/lib/dashboards/task-views";
import { TASKS_SHOWN, workTasks, type WorkTasks } from "@/lib/dashboards/work-tasks";
import type { FormState } from "@/lib/form";
import { closeTaskAction, pickUpTaskAction } from "../tasks/actions";

export async function workTasksAction(view: string): Promise<WorkTasks | null> {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN" || !isTaskView(view)) return null;
  return workTasks(user, view);
}

const plural = (n: number) => `${n} task${n === 1 ? "" : "s"}`;

/** Pick up or close the tasks at these addresses; says how many were done and why others were not. */
export async function workTasksBulkAction(op: string, hrefs: string[]): Promise<FormState> {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN" || (op !== "pickup" && op !== "close") || !Array.isArray(hrefs)) return { error: "Choose an action." };
  const tasks = [...new Set(hrefs.slice(0, TASKS_SHOWN))].flatMap((h) => (typeof h === "string" ? (taskOf(h) ?? []) : []));
  if (!tasks.length) return { error: "Tick at least one task." };
  let done = 0;
  const refused: string[] = [];
  for (const t of tasks) {
    let r: FormState;
    if (t.kind === "activity") {
      try {
        await updateActivity(t.id, op === "close" ? { status: "COMPLETED" } : { ownerId: user.id }, user);
        r = { ok: true };
      } catch (err) {
        if (!(err instanceof ActivityError)) throw err;
        r = { error: err.message };
      }
    } else {
      r = await (op === "close" ? closeTaskAction(t.kind, t.id) : pickUpTaskAction(t.kind, t.id));
    }
    if (r?.error) refused.push(r.error);
    else done++;
  }
  revalidatePath("/dashboard");
  const said = op === "close" ? `${plural(done)} closed.` : `${plural(done)} picked up.`;
  if (refused.length) return { error: `${said} ${plural(refused.length)} not changed: ${[...new Set(refused)].join(" ")}` };
  return { ok: true, message: said };
}
