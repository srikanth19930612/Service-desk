"use server";

import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { hashPassword, PasswordSchema, passwordTooShort } from "@/lib/auth/password";
import { mailPasswordChanged } from "@/lib/auth/owner-mail";
import { claimResetLink, revokeResetLinks } from "@/lib/auth/reset-tokens";
import { hashToken } from "@/lib/auth/session";
import { clearAccountFailures, clearCodeFailures } from "@/lib/auth/throttle";
import { db } from "@/lib/db";

export type ResetState = { error?: string; fieldErrors?: Record<string, string[]> } | undefined;

const INVALID = "This reset link is invalid or has expired. Request a new one.";

/** The link was used by another post in the meantime; nothing was changed. */
class LinkSpent extends Error {}

const ResetSchema = z
  .object({ token: z.string().min(20), password: PasswordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], error: "Passwords do not match." });

export async function resetPassword(_: ResetState, formData: FormData): Promise<ResetState> {
  const parsed = ResetSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const short = await passwordTooShort(parsed.data.password);
  if (short) return { fieldErrors: { password: [short] } };

  const record = await db.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(parsed.data.token) },
  });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    return { error: INVALID };
  }
  const passwordHash = await hashPassword(parsed.data.password);
  try {
    await db.$transaction(async (tx) => {
      // SEC-28: used once, for certain: of two posts of this link at once, only one gets past here.
      if (!(await claimResetLink(record.id, tx))) throw new LinkSpent();
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      });
      // SEC-28: any other reset or invite link still open for the account ends with this password.
      await revokeResetLinks(record.userId, tx);
      // Sign out everywhere after a reset.
      await tx.session.deleteMany({ where: { userId: record.userId } });
      await audit({ actorId: record.userId, action: "password.reset", entityType: "User", entityId: record.userId }, tx);
    });
  } catch (err) {
    if (err instanceof LinkSpent) return { error: INVALID };
    throw err;
  }
  // Failed sign-ins before the new password no longer hold the account back (Phase 161).
  await clearAccountFailures(record.userId);
  // SEC-30: and wrong codes too. The emailed link proves the owner, and a new password shuts out
  // whoever typed them, so the owner's way back is never blocked by a hold.
  await clearCodeFailures(record.userId);
  // SEC-29: the owner hears of every new password.
  await mailPasswordChanged(record.userId, "reset with an emailed link");
  redirect("/login?reset=1");
}
