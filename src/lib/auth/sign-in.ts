import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { createSession } from "./session";
import { clearAccountFailures } from "./throttle";

/**
 * The last step of a sign-in with a password: the session starts and the sign-in is recorded.
 * Reached straight after the password, or after the two-factor code (Phase 164).
 */
export async function finishSignIn(userId: string, ip: string | null, changes?: Prisma.InputJsonValue) {
  await db.user.update({ where: { id: userId }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await clearAccountFailures(userId);
  await createSession(userId);
  await audit({ actorId: userId, action: "login", entityType: "User", entityId: userId, ipAddress: ip, changes });
}

/** Where a person lands after signing in when no page was asked for. */
export const homeFor = (userType: string) => (userType === "TECHNICIAN" ? "/" : "/portal");
