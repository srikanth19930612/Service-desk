"use server";

// The milestone page's form and Delete, and the comments on projects and milestones.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, type FormState } from "@/lib/form";
import { addProjectComment, deleteProjectComment, editProjectComment, ProjectCommentError, ProjectCommentSchema } from "@/lib/projects/comments";
import { deleteMilestone, saveMilestone } from "@/lib/projects/milestones";
import { ProjectError, projectAccess, seesMilestone } from "@/lib/projects/service";

const text = (formData: FormData, k: string) => (String(formData.get(k) ?? "").trim() === "" ? null : String(formData.get(k)).trim());
const day = (formData: FormData, k: string) => {
  const v = text(formData, k);
  return v ? new Date(`${v}T00:00:00Z`) : null;
};

/** New (`milestoneId` null) or edited milestone; back to its page. */
export async function saveMilestoneAction(id: string, milestoneId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const access = await projectAccess(user, id);
  const current = milestoneId ? await db.projectMilestone.findFirst({ where: { id: milestoneId, projectId: id }, select: { ownerId: true } }) : null;
  const ownerId = text(formData, "ownerId");
  const allowed = access && (milestoneId ? access.milestones.edit && current && seesMilestone(access, user.id, current) : access.milestones.add);
  // Someone who sees only their own milestones keeps them theirs.
  if (!access || !allowed || !seesMilestone(access, user.id, { ownerId })) return { error: "You cannot change this milestone." };
  let savedId: string;
  try {
    savedId = (
      await saveMilestone(
        id,
        milestoneId,
        {
          title: text(formData, "title") ?? "",
          description: text(formData, "description"),
          ownerId,
          statusId: text(formData, "statusId"),
          priorityId: text(formData, "priorityId"),
          startDate: day(formData, "startDate"),
          dueDate: day(formData, "dueDate"),
          actualStart: day(formData, "actualStart"),
          actualEnd: day(formData, "actualEnd"),
          estimatedHours: text(formData, "estimatedHours"),
          actualHours: text(formData, "actualHours"),
          projectedEnd: day(formData, "projectedEnd"),
        },
        { id: user.id, name: user.name, type: "user" },
      )
    ).id;
  } catch (err) {
    if (err instanceof ProjectError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath(`/projects/${id}`);
  redirect(`/projects/${id}/milestones/${savedId}`);
}

export async function deleteMilestoneAction(id: string, milestoneId: string): Promise<FormState> {
  const user = await requireUser();
  const access = await projectAccess(user, id);
  const m = await db.projectMilestone.findFirst({ where: { id: milestoneId, projectId: id }, select: { ownerId: true } });
  if (!access?.milestones.delete || !m || !seesMilestone(access, user.id, m)) return { error: "You cannot delete this milestone." };
  try {
    await deleteMilestone(id, milestoneId, { id: user.id, name: user.name, type: "user" });
  } catch (err) {
    if (err instanceof ProjectError) return { error: err.message };
    throw err;
  }
  revalidatePath(`/projects/${id}`);
  redirect(`/projects/${id}`);
}

const failed = (err: unknown): FormState => {
  if (err instanceof ProjectCommentError) return { error: err.message };
  throw err;
};
const pathsFor = (projectId: string) => revalidatePath(`/projects/${projectId}`, "layout");

export async function addProjectCommentAction(projectId: string, milestoneId: string | null, parentId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseForm(ProjectCommentSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    await addProjectComment(user, projectId, milestoneId, parsed.data, parentId);
  } catch (err) {
    return failed(err);
  }
  pathsFor(projectId);
  return { ok: true, message: parentId ? "Reply added." : "Comment added." };
}

export async function editProjectCommentAction(projectId: string, commentId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseForm(ProjectCommentSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    await editProjectComment(user, commentId, parsed.data);
  } catch (err) {
    return failed(err);
  }
  pathsFor(projectId);
  return { ok: true, message: "Comment updated." };
}

export async function deleteProjectCommentAction(projectId: string, commentId: string): Promise<FormState> {
  const user = await requireUser();
  try {
    await deleteProjectComment(user, commentId);
  } catch (err) {
    return failed(err);
  }
  pathsFor(projectId);
  return { ok: true, message: "Comment deleted." };
}
