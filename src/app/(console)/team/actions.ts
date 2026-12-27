"use server";

import { revalidatePath } from "next/cache";
import { can, requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { opensSetup } from "@/lib/permissions";
import { broadcast, BroadcastError } from "@/lib/presence";

/** Supervisors (who may assign requests) and admins can broadcast to technicians. */
export async function broadcastAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const isAdmin = opensSetup(user.grants);
  if (user.userType !== "TECHNICIAN" || !(isAdmin || can(user, "requests", "assign"))) return { error: "You cannot send broadcasts." };
  try {
    const n = await broadcast(user, { message: String(formData.get("message") ?? ""), groupId: String(formData.get("groupId") ?? "") || null });
    revalidatePath("/team");
    return { ok: true, message: `Sent to ${n} technician${n === 1 ? "" : "s"}.` };
  } catch (err) {
    if (err instanceof BroadcastError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
}
