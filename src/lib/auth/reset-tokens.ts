// SEC-28: the life of password links (reset and invite). Kept apart from reset.ts, which sends
// mail, so the server's reset script can use it too.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

type Tx = Prisma.TransactionClient | typeof db;

/**
 * Marks a link used, if and only if it is still unused and in date. Done in one UPDATE, so of two
 * posts of the same link at once only one can win: the other finds it used and changes nothing.
 */
export async function claimResetLink(id: string, tx: Tx = db) {
  const now = new Date();
  const { count } = await tx.passwordResetToken.updateMany({ where: { id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
  return count === 1;
}

/** A new password ends every reset or invite link still open for the account. */
export async function revokeResetLinks(userId: string, tx: Tx = db) {
  const { count } = await tx.passwordResetToken.deleteMany({ where: { userId, usedAt: null } });
  return count;
}
