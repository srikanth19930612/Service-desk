"use server";

import { revalidatePath } from "next/cache";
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
