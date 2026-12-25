"use server";

// A release stage's Approvals, and deciding a release approval (from the stage card or My approvals).
import { revalidatePath } from "next/cache";
import { requireUser, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { addReleaseApprovalLevel, decideReleaseApproval, deleteReleaseApprovalLevel } from "@/lib/releases/approvals";
import { oneReleaseWhere } from "@/lib/releases/scope";
import { ReleaseError, type ReleaseActor } from "@/lib/releases/service";
import { stageRights } from "@/lib/stage-roles";

const actorOf = (u: CurrentUser): ReleaseActor => ({ id: u.id, name: u.name, type: "user" });

function fail(err: unknown): FormState {
  if (err instanceof ReleaseError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

/** The release when the person may add (or delete) approval levels on the stage (Setup > Release roles), else null. */
async function editableStage(user: CurrentUser, id: string, stage: string, what: "add" | "delete" = "add") {
  const where = oneReleaseWhere(user, "edit", id);
  const release = where ? await db.release.findFirst({ where, select: { id: true, number: true } }) : null;
  if (!release) return null;
  const rights = await stageRights(user, "RELEASE", id);
  if (!rights) return release;
  return (what === "add" ? rights.canAddApprovals(stage) : rights.canDeleteApprovals(stage)) ? release : null;
}

function revalidate(number?: number) {
  if (number) revalidatePath(`/releases/${number}`);
  revalidatePath("/approvals");
  revalidatePath("/");
  revalidatePath("/dashboard");
}

/** "Save and Send" on a stage's Approvals. */
export async function addReleaseApprovalLevelAction(releaseId: string, stage: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await editableStage(user, releaseId, stage);
  if (!r) return { error: "You cannot add approvals on this stage." };
  try {
    await addReleaseApprovalLevel(
      releaseId,
      { stage, name: String(formData.get("name") ?? ""), rule: String(formData.get("rule") ?? "ANYONE") as "ANYONE", approvers: formData.getAll("approvers").filter((v): v is string => typeof v === "string" && v.length > 0) },
      actorOf(user),
    );
  } catch (err) {
    return fail(err);
  }
  revalidate(r.number);
  return { ok: true, message: "Approval level saved." };
}

export async function deleteReleaseApprovalLevelAction(releaseId: string, levelId: string): Promise<FormState> {
  const user = await requireUser();
  const level = await db.releaseApprovalLevel.findFirst({ where: { id: levelId, releaseId }, select: { stage: true } });
  const r = level ? await editableStage(user, releaseId, level.stage, "delete") : null;
  if (!r) return { error: "You cannot delete approvals on this stage." };
  try {
    await deleteReleaseApprovalLevel(releaseId, levelId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidate(r.number);
  return { ok: true, message: "Approval level deleted." };
}

/** The approver, or their delegate, decides (checked in decideReleaseApproval). */
export async function decideReleaseApprovalAction(approvalId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const decision = formData.get("decision") === "REJECTED" ? "REJECTED" : "APPROVED";
  const comment = String(formData.get("comment") ?? "").slice(0, 2000) || null;
  try {
    await decideReleaseApproval(approvalId, decision, comment, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  const a = await db.releaseApproval.findUnique({ where: { id: approvalId }, select: { level: { select: { release: { select: { number: true } } } } } });
  revalidate(a?.level.release.number);
  return { ok: true, message: decision === "APPROVED" ? "Approved." : "Rejected." };
}
