// Per-IP throttling for sign-in and password reset requests, stored in the database so it
// holds across several web server processes. The per-account lockout (login/actions.ts) stops
// guessing one password; this stops one address spraying many accounts or reset emails.
import { db } from "@/lib/db";

export const LIMITS = {
  /** Failed sign-ins per address. */
  login: { max: 30, minutes: 15 },
  /** Password reset requests per address. */
  reset: { max: 10, minutes: 60 },
} as const;
export type AttemptKind = keyof typeof LIMITS;

export { clientIp } from "./client-ip";

/** True when the address has used up its attempts for this kind. */
export async function isThrottled(kind: AttemptKind, ip: string | null) {
  const { max, minutes } = LIMITS[kind];
  const count = await db.authAttempt.count({ where: { kind, ip: ip ?? "unknown", createdAt: { gt: new Date(Date.now() - minutes * 60_000) } } });
  return count >= max;
}

export async function recordAttempt(kind: AttemptKind, ip: string | null) {
  await db.authAttempt.create({ data: { kind, ip: ip ?? "unknown" } });
}

/** Worker housekeeping: attempts older than a day no longer matter. */
export async function purgeAttempts(now = new Date()) {
  const { count } = await db.authAttempt.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 24 * 3600_000) } } });
  return count;
}
