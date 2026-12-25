"use server";

// A change stage's Approvals, and deciding a change approval (from the stage card or My approvals).
import { revalidatePath } from "next/cache";
import { requireUser, type CurrentUser } from "@/lib/auth/session";
import { addChangeApprovalLevel, decideChangeApproval, deleteChangeApprovalLevel } from "@/lib/changes/approvals";
import { oneChangeWhere } from "@/lib/changes/scope";
import { ChangeError, type ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { stageRights } from "@/lib/stage-roles";

const actorOf = (u: CurrentUser): ChangeActor => ({ id: u.id, name: u.name, type: "user" });

function fail(err: unknown): FormState {
  if (err instanceof ChangeError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

/** The change when the person may edit it and the stage (Setup > Change roles), else null. */
async function editableStage(user: CurrentUser, id: string, stage: string) {
  const where = oneChangeWhere(user, "edit", id);
  const change = where ? await db.change.findFirst({ where, select: { id: true, number: true } }) : null;
  if (!change) return null;
  const rights = await stageRights(user, "CHANGE", id);
  return rights && !rights.canEdit(stage) ? null : change;
}

function revalidate(number?: number) {
  if (number) revalidatePath(`/changes/${number}`);
  revalidatePath("/approvals");
  revalidatePath("/");
  revalidatePath("/dashboard");
}

/** "Save and Send" on a stage's Approvals. */
export async function addChangeApprovalLevelAction(changeId: string, stage: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await editableStage(user, changeId, stage);
  if (!c) return { error: "You cannot edit this stage." };
  try {
    await addChangeApprovalLevel(
      changeId,
      { stage, name: String(formData.get("name") ?? ""), rule: String(formData.get("rule") ?? "ANYONE") as "ANYONE", approvers: formData.getAll("approvers").filter((v): v is string => typeof v === "string" && v.length > 0) },
      actorOf(user),
    );
  } catch (err) {
    return fail(err);
  }
  revalidate(c.number);
  return { ok: true, message: "Approval level saved." };
}

export async function deleteChangeApprovalLevelAction(changeId: string, levelId: string): Promise<FormState> {
  const user = await requireUser();
  const level = await db.changeApprovalLevel.findFirst({ where: { id: levelId, changeId }, select: { stage: true } });
  const c = level ? await editableStage(user, changeId, level.stage) : null;
  if (!c) return { error: "You cannot edit this stage." };
  try {
    await deleteChangeApprovalLevel(changeId, levelId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidate(c.number);
  return { ok: true, message: "Approval level deleted." };
}

/** The approver, or their delegate, decides (checked in decideChangeApproval). */
export async function decideChangeApprovalAction(approvalId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const decision = formData.get("decision") === "REJECTED" ? "REJECTED" : "APPROVED";
  const comment = String(formData.get("comment") ?? "").slice(0, 2000) || null;
  try {
    await decideChangeApproval(approvalId, decision, comment, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  const a = await db.changeApproval.findUnique({ where: { id: approvalId }, select: { level: { select: { change: { select: { number: true } } } } } });
  revalidate(a?.level.change.number);
  return { ok: true, message: decision === "APPROVED" ? "Approved." : "Rejected." };
}
