"use server";

// Comments on a solution, from its console page or its portal article page. `where` only
// narrows: people who are not technicians get the portal's rules wherever they are.
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { parseForm, type FormState } from "@/lib/form";
import { addSolutionComment, deleteSolutionComment, editSolutionComment, setSolutionCommentShown, SolutionCommentError, SolutionCommentSchema, type CommentWhere } from "@/lib/solutions/comments";

const failed = (err: unknown): FormState => {
  if (err instanceof SolutionCommentError) return { error: err.message };
  throw err;
};

function revalidate() {
  revalidatePath("/solutions/[number]", "page");
  revalidatePath("/portal/solutions/[number]", "page");
  revalidatePath("/solutions");
}

export async function addSolutionCommentAction(solutionId: string, where: CommentWhere, parentId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseForm(SolutionCommentSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    await addSolutionComment(solutionId, user, where, parsed.data, parentId);
  } catch (err) {
    return failed(err);
  }
  revalidate();
  return { ok: true, message: parentId ? "Reply added." : "Comment added." };
}

export async function editSolutionCommentAction(commentId: string, where: CommentWhere, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseForm(SolutionCommentSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    await editSolutionComment(commentId, user, where, parsed.data);
  } catch (err) {
    return failed(err);
  }
  revalidate();
  return { ok: true, message: "Comment updated." };
}

export async function deleteSolutionCommentAction(commentId: string, where: CommentWhere): Promise<FormState> {
  const user = await requireUser();
  try {
    await deleteSolutionComment(commentId, user, where);
  } catch (err) {
    return failed(err);
  }
  revalidate();
  return { ok: true, message: "Comment deleted." };
}

export async function solutionCommentShownAction(commentId: string, where: CommentWhere, show: boolean): Promise<FormState> {
  const user = await requireUser();
  try {
    await setSolutionCommentShown(commentId, user, where, show);
  } catch (err) {
    return failed(err);
  }
  revalidate();
  return { ok: true, message: show ? "Requesters can see this comment." : "Only technicians can see this comment." };
}
