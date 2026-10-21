"use server";

// Comments on a task's page. Access is checked again on the server (taskContext).
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { parseForm, type FormState } from "@/lib/form";
import { addTaskComment, deleteTaskComment, editTaskComment, TaskCommentError, TaskCommentSchema, taskUrl, type TaskPageKind } from "@/lib/tasks/context";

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
