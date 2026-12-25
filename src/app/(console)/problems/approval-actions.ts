"use server";

// The problem's Approvals tab, and deciding a problem approval (from the tab or My approvals).
import { revalidatePath } from "next/cache";
import { requireUser, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { addApprovalLevel, decideProblemApproval, deleteApprovalLevel } from "@/lib/problems/approvals";
import { oneProblemWhere } from "@/lib/problems/scope";
import { ProblemError, type ProblemActor } from "@/lib/problems/service";

const actorOf = (u: CurrentUser): ProblemActor => ({ id: u.id, name: u.name, type: "user" });

function fail(err: unknown): FormState {
  if (err instanceof ProblemError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

async function editable(user: CurrentUser, id: string) {
  const where = oneProblemWhere(user, "edit", id);
  return where ? db.problem.findFirst({ where, select: { id: true, number: true } }) : null;
}

function revalidate(number?: number) {
  if (number) revalidatePath(`/problems/${number}`);
  revalidatePath("/approvals");
  revalidatePath("/");
  revalidatePath("/dashboard");
}

/** "Save and Send": the new level is sent at once when no earlier level is waiting. */
export async function addApprovalLevelAction(problemId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const p = await editable(user, problemId);
  if (!p) return { error: "You cannot edit this problem." };
  try {
    await addApprovalLevel(
      problemId,
      {
        name: String(formData.get("name") ?? ""),
        rule: String(formData.get("rule") ?? "ANYONE") as "ANYONE",
        approvers: formData.getAll("approvers").filter((v): v is string => typeof v === "string" && v.length > 0),
      },
      actorOf(user),
    );
  } catch (err) {
    return fail(err);
  }
  revalidate(p.number);
  return { ok: true, message: "Approval level saved." };
}

export async function deleteApprovalLevelAction(problemId: string, levelId: string): Promise<FormState> {
  const user = await requireUser();
  const p = await editable(user, problemId);
  if (!p) return { error: "You cannot edit this problem." };
  try {
    await deleteApprovalLevel(problemId, levelId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidate(p.number);
  return { ok: true, message: "Approval level deleted." };
}

/** The approver, or their delegate, decides (checked in decideProblemApproval). */
export async function decideProblemApprovalAction(approvalId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const decision = formData.get("decision") === "REJECTED" ? "REJECTED" : "APPROVED";
  const comment = String(formData.get("comment") ?? "").slice(0, 2000) || null;
  try {
    await decideProblemApproval(approvalId, decision, comment, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  const p = await db.problemApproval.findUnique({ where: { id: approvalId }, select: { level: { select: { problem: { select: { number: true } } } } } });
  revalidate(p?.level.problem.number);
  return { ok: true, message: decision === "APPROVED" ? "Approved." : "Rejected." };
}
