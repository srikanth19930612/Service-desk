"use server";

import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { hashPassword, PasswordSchema } from "@/lib/auth/password";
import { hashToken } from "@/lib/auth/session";
import { clearAccountFailures } from "@/lib/auth/throttle";
import { db } from "@/lib/db";

export type ResetState = { error?: string; fieldErrors?: Record<string, string[]> } | undefined;

const ResetSchema = z
  .object({ token: z.string().min(20), password: PasswordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], error: "Passwords do not match." });

export async function resetPassword(_: ResetState, formData: FormData): Promise<ResetState> {
  const parsed = ResetSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const record = await db.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(parsed.data.token) },
  });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    return { error: "This reset link is invalid or has expired. Request a new one." };
  }
  const passwordHash = await hashPassword(parsed.data.password);
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
    });
    await tx.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } });
    // Sign out everywhere after a reset.
    await tx.session.deleteMany({ where: { userId: record.userId } });
    await audit({ actorId: record.userId, action: "password.reset", entityType: "User", entityId: record.userId }, tx);
  });
  // Failed sign-ins before the new password no longer hold the account back (Phase 161).
  await clearAccountFailures(record.userId);
  redirect("/login?reset=1");
}
