"use server";

// Comments on a task's page. Access is checked again on the server (taskContext).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { parseForm, type FormState } from "@/lib/form";
import { ProjectError } from "@/lib/projects/service";
import { RequestError } from "@/lib/requests/service";
import { addTaskComment, deleteTaskComment, editTaskComment, TaskCommentError, TaskCommentSchema, taskUrl, type TaskPageKind } from "@/lib/tasks/context";
import { addTaskLink, closeTask, deleteTaskFromPage, logTaskTime, pickUpTask, removeTaskLink, TaskActionError, startTaskTimer, stopTaskTimer } from "@/lib/tasks/operations";
import { WorkError } from "@/lib/work/items";

const failed = (err: unknown): FormState => {
  if (err instanceof TaskCommentError) return { error: err.message };
  throw err;
};

export async function addTaskCommentAction(kind: TaskPageKind, id: string, parentId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseForm(TaskCommentSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    await addTaskComment(user, kind, id, parsed.data, parentId);
  } catch (err) {
    return failed(err);
  }
  revalidatePath(taskUrl(kind, id));
  return { ok: true, message: parentId ? "Reply added." : "Comment added." };
}

export async function editTaskCommentAction(commentId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseForm(TaskCommentSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    const ctx = await editTaskComment(user, commentId, parsed.data);
    revalidatePath(taskUrl(ctx.kind, ctx.id));
  } catch (err) {
    return failed(err);
  }
  return { ok: true, message: "Comment updated." };
}

export async function deleteTaskCommentAction(commentId: string): Promise<FormState> {
  const user = await requireUser();
  try {
    const ctx = await deleteTaskComment(user, commentId);
    revalidatePath(taskUrl(ctx.kind, ctx.id));
  } catch (err) {
    return failed(err);
  }
  return { ok: true, message: "Comment deleted." };
}

// Close, Pick up, Delete, preceding tasks and time ------------------------------------

/** Errors the record's own task code gives back (closure rules among them). */
const refused = (err: unknown): FormState => {
  if (err instanceof TaskActionError || err instanceof RequestError || err instanceof WorkError || err instanceof ProjectError) return { error: err.message };
  throw err;
};

async function run(kind: TaskPageKind, id: string, fn: () => Promise<unknown>, message: string): Promise<FormState> {
  try {
    await fn();
  } catch (err) {
    return refused(err);
  }
  revalidatePath(taskUrl(kind, id));
  return { ok: true, message };
}

export async function closeTaskAction(kind: TaskPageKind, id: string): Promise<FormState> {
  const user = await requireUser();
  return run(kind, id, () => closeTask(user, kind, id), "Task closed.");
}

export async function pickUpTaskAction(kind: TaskPageKind, id: string): Promise<FormState> {
  const user = await requireUser();
  return run(kind, id, () => pickUpTask(user, kind, id), "The task is yours.");
}

export async function deleteTaskPageAction(kind: TaskPageKind, id: string): Promise<FormState> {
  const user = await requireUser();
  let back: string;
  try {
    back = await deleteTaskFromPage(user, kind, id);
  } catch (err) {
    return refused(err);
  }
  redirect(back);
}

export async function addTaskLinkAction(kind: TaskPageKind, id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const dependsOnId = String(formData.get("dependsOnId") ?? "");
  if (!dependsOnId) return { fieldErrors: { dependsOnId: ["Choose a task."] } };
  return run(kind, id, () => addTaskLink(user, kind, id, dependsOnId), "Preceding task added.");
}

export async function removeTaskLinkAction(kind: TaskPageKind, id: string, dependsOnId: string): Promise<FormState> {
  const user = await requireUser();
  return run(kind, id, () => removeTaskLink(user, kind, id, dependsOnId), "Preceding task removed.");
}

export async function logTaskTimeAction(kind: TaskPageKind, id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const minutes = Math.round(Number(formData.get("hours") || 0) * 60 + Number(formData.get("minutes") || 0));
  if (!Number.isFinite(minutes) || minutes < 1) return { fieldErrors: { minutes: ["Enter the time spent."] } };
  const text = (k: string) => String(formData.get(k) ?? "").trim() || null;
  return run(kind, id, () => logTaskTime(user, kind, id, { minutes, description: text("description"), typeId: text("typeId"), otherCharges: text("otherCharges") ?? 0 }), "Time logged.");
}

/** Start timer on the task page. */
export async function startTimerAction(kind: TaskPageKind, id: string): Promise<FormState> {
  const user = await requireUser();
  return run(kind, id, () => startTaskTimer(user, kind, id), "Timer started.");
}

/** Stop timer: the time goes on the task's worklogs. */
export async function stopTimerAction(kind: TaskPageKind, id: string): Promise<FormState> {
  const user = await requireUser();
  return run(kind, id, () => stopTaskTimer(user, kind, id), "Timer stopped; the time is logged.");
}
