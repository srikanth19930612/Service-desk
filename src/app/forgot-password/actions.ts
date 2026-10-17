"use server";

import * as z from "zod";
import { audit } from "@/lib/audit";
import { sendPasswordLink } from "@/lib/auth/reset";
import { db } from "@/lib/db";

export type ForgotState = { done?: boolean; error?: string } | undefined;

export async function requestPasswordReset(_: ForgotState, formData: FormData): Promise<ForgotState> {
  const parsed = z.email().trim().toLowerCase().safeParse(formData.get("email"));
  if (!parsed.success) return { error: "Enter a valid email address." };

  const user = await db.user.findUnique({ where: { email: parsed.data } });
  // Same response whether or not the account exists, so emails cannot be enumerated.
  if (user && user.isActive && user.loginEnabled) {
    const recent = await db.passwordResetToken.count({
      where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 15 * 60_000) } },
    });
    if (recent < 3) {
      await db.$transaction(async (tx) => {
        await sendPasswordLink(user, "reset", tx);
        await audit({ actorId: user.id, action: "password.reset_requested", entityType: "User", entityId: user.id }, tx);
      });
    }
  }
  return { done: true };
}
