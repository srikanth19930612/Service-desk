"use server";

// Phase 262: delegating one problem, change or release approval from My approvals, and taking it
// back. The checks (approver only, settings, an able delegate) are in approval-level-delegation.
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { delegateLevelApproval, takeBackLevelApproval, type LevelKind } from "@/lib/approval-level-delegation";
import { ChangeError } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { ProblemError } from "@/lib/problems/service";
import { ReleaseError } from "@/lib/releases/service";

const KINDS: readonly LevelKind[] = ["problem", "change", "release"];

function fail(err: unknown): FormState {
  if (err instanceof ProblemError || err instanceof ChangeError || err instanceof ReleaseError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

/** The record page of the approval, refreshed with My approvals and the home rail. */
async function refresh(kind: LevelKind, approvalId: string) {
  revalidatePath("/approvals");
  revalidatePath("/");
  revalidatePath("/dashboard");
  const number =
    kind === "problem"
      ? (await db.problemApproval.findUnique({ where: { id: approvalId }, select: { level: { select: { problem: { select: { number: true } } } } } }))?.level.problem.number
      : kind === "change"
        ? (await db.changeApproval.findUnique({ where: { id: approvalId }, select: { level: { select: { change: { select: { number: true } } } } } }))?.level.change.number
        : (await db.releaseApproval.findUnique({ where: { id: approvalId }, select: { level: { select: { release: { select: { number: true } } } } } }))?.level.release.number;
  if (number) revalidatePath(`/${kind}s/${number}`);
}

export async function delegateLevelApprovalAction(kind: LevelKind, approvalId: string, _: FormState, formData: FormData): Promise<FormState> {
  if (!KINDS.includes(kind)) return { error: "Unknown approval." };
  const user = await requireUser();
  const email = String(formData.get("delegateEmail") ?? "").trim();
  if (!email) return { fieldErrors: { delegateEmail: ["Enter their email address."] } };
  const delegate = await db.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
  if (!delegate) return { fieldErrors: { delegateEmail: ["No active technician has that email address."] } };
  let name = "";
  try {
    name = (await delegateLevelApproval(kind, approvalId, delegate.id, { id: user.id, name: user.name, type: "user" })).name;
  } catch (err) {
    return fail(err);
  }
  await refresh(kind, approvalId);
  return { ok: true, message: `Delegated to ${name}.` };
}

export async function takeBackLevelApprovalAction(kind: LevelKind, approvalId: string): Promise<FormState> {
  if (!KINDS.includes(kind)) return { error: "Unknown approval." };
  const user = await requireUser();
  try {
    await takeBackLevelApproval(kind, approvalId, { id: user.id, name: user.name, type: "user" });
  } catch (err) {
    return fail(err);
  }
  await refresh(kind, approvalId);
  return { ok: true, message: "Taken back." };
}
