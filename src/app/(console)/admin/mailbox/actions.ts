"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";

/** Puts a failed outgoing email back in the queue; the worker sends it on its next run. */
export async function retryEmail(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const done = await db.emailMessage.updateMany({
    where: { id, direction: "OUTBOUND", status: "FAILED" },
    data: { status: "QUEUED", attempts: 0, lastError: null, sendAfter: new Date() },
  });
  if (!done.count) return { error: "That email is no longer waiting to be sent again." };
  await audit({ actorId: admin.id, action: "email.retried", entityType: "EmailMessage", entityId: id });
  revalidatePath("/admin/mailbox");
  return { ok: true };
}
