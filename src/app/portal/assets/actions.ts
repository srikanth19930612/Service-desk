"use server";

import { revalidatePath } from "next/cache";
import { answerAsHolder, AuditError } from "@/lib/assets/audits";
import { AssetError, respondToAcknowledgement } from "@/lib/assets/service";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";

/** The signed-in person confirms (or disputes) an asset assigned to them. */
export async function acknowledgeAsset(ackId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const accept = formData.get("answer") === "yes";
  try {
    await respondToAcknowledgement(ackId, user.id, accept, String(formData.get("comment") ?? "").trim() || null);
  } catch (err) {
    if (err instanceof AssetError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/portal/assets");
  return { ok: true, message: accept ? "Thanks, confirmed." : "Thanks, we will look into it." };
}

/**
 * Phase 363: the signed-in person's own answer to an asset audit, for an asset that is theirs right
 * now: Audited (they have it) or Missing, with an optional short note. Every check is on the server
 * (answerAsHolder): the item named in the form is only ever a claim.
 */
export async function answerAudit(itemId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const answers = formData.getAll("answer");
  try {
    const r = await answerAsHolder({ id: user.id, name: user.name }, itemId, answers.length === 1 ? answers[0] : null, formData.get("note"));
    revalidatePath("/portal/assets");
    revalidatePath("/portal");
    return { ok: true, message: `Thanks. Recorded as ${r.word}.` };
  } catch (err) {
    if (err instanceof AuditError) return { error: err.fieldErrors ? undefined : err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
}
