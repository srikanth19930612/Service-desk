"use server";

// The milestone page's form and Delete (to the trash, Phase 190), the Trashed milestones view's
// Restore and Delete, and the comments on projects and milestones.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { seenOptions } from "@/lib/edit-collisions";
import { LIVE_MILESTONE } from "@/lib/projects/trash";
import { parseForm, type FormState } from "@/lib/form";
import { addProjectComment, deleteProjectComment, editProjectComment, ProjectCommentError, ProjectCommentSchema } from "@/lib/projects/comments";
import { isMilestoneOp } from "@/lib/projects/milestone-list";
import { bulkMilestones, deleteMilestone, deleteMilestonesForGood, restoreMilestones, saveMilestone } from "@/lib/projects/milestones";
import { ProjectError, projectAccess, seesMilestone } from "@/lib/projects/service";
import { detachMilestoneRelease } from "@/lib/projects/milestone-release";
import { checkFormFiles, formFiles, formRemovals, saveWithFormFiles } from "@/lib/record-attachments";

const text = (formData: FormData, k: string) => (String(formData.get(k) ?? "").trim() === "" ? null : String(formData.get(k)).trim());
const day = (formData: FormData, k: string) => {
  const v = text(formData, k);
  return v ? new Date(`${v}T00:00:00Z`) : null;
};

/** New (`milestoneId` null) or edited milestone; back to its page. */
export async function saveMilestoneAction(id: string, milestoneId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const access = await projectAccess(user, id);
  const current = milestoneId ? await db.projectMilestone.findFirst({ where: { id: milestoneId, projectId: id, ...LIVE_MILESTONE }, select: { ownerId: true } }) : null;
  const ownerId = text(formData, "ownerId");
  const allowed = access && (milestoneId ? access.milestones.edit && current && seesMilestone(access, user.id, current) : access.milestones.add);
  // Someone who sees only their own milestones keeps them theirs.
  if (!access || !allowed || !seesMilestone(access, user.id, { ownerId })) return { error: "You cannot change this milestone." };
  // Phase 194: the form's files, checked before anything is saved.
  const files = formFiles(formData);
  const removals = formRemovals(formData);
  const fileError = await checkFormFiles(user, "milestone", milestoneId, files, removals);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  let savedId: string;
  try {
    savedId = (
      await saveWithFormFiles(user, "milestone", files, removals, () => saveMilestone(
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
        // Phase 276: an edit page opened before someone else's change asks before putting their values back.
        milestoneId ? seenOptions(formData, user) : {},
      ), (m) => m.id)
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
  const m = await db.projectMilestone.findFirst({ where: { id: milestoneId, projectId: id, ...LIVE_MILESTONE }, select: { ownerId: true } });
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

/** Phase 176: Close, Pick up, Assign owner and Delete on the milestones ticked in the Milestones tab. */
export async function bulkMilestoneAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const op = formData.get("op");
  if (!isMilestoneOp(op)) return { error: "Choose what to do with the selected milestones." };
  const result = await bulkMilestones(user, id, formData.getAll("ids").map(String), op, text(formData, "ownerId"));
  // The layout too: the milestone pages under the project.
  revalidatePath(`/projects/${id}`, "layout");
  return result;
}

/** Phase 190: Restore and Delete (for good) on the milestones ticked in the Trashed milestones view. */
export async function trashedMilestoneAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const op = formData.get("op");
  if (op !== "restore" && op !== "purge") return { error: "Choose what to do with the selected milestones." };
  const ids = formData.getAll("ids").map(String).filter(Boolean);
  if (!ids.length) return { error: "Select at least one milestone." };
  let done: number;
  try {
    done = op === "restore" ? await restoreMilestones(user, id, ids) : await deleteMilestonesForGood(user, id, ids);
  } catch (err) {
    if (err instanceof ProjectError) return { error: err.message };
    throw err;
  }
  revalidatePath(`/projects/${id}`, "layout");
  if (!done) return { error: "None of the selected milestones is in the trash any more." };
  return { ok: true, message: `${done} milestone(s) ${op === "restore" ? "restored" : "deleted for good"}.` };
}

/**
 * Phase 184: Detach on the milestone page's Associated release, as in the reference: for people
 * who may edit the milestone, on a release they may see (the release's own page links it).
 */
export async function detachMilestoneReleaseAction(projectId: string, milestoneId: string, releaseId: string): Promise<FormState> {
  const user = await requireUser();
  const result = await detachMilestoneRelease(user, projectId, milestoneId, releaseId);
  if ("error" in result) return { error: result.error };
  pathsFor(projectId);
  return { ok: true, message: "Release detached." };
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
