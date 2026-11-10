// Per-IP throttling for sign-in and password reset requests, stored in the database so it
// holds across several web server processes. The per-account limits (below) stop guessing one
// password; the per-address limit stops one address spraying many accounts or reset emails.
import { db } from "@/lib/db";

export const LIMITS = {
  /** Failed sign-ins per address. */
  login: { max: 30, minutes: 15 },
  /** Password reset requests per address. */
  reset: { max: 10, minutes: 60 },
} as const;
export type AttemptKind = keyof typeof LIMITS;

/**
 * Phase 161 (SEC-08): failed sign-ins to one account. Five from one address stop that address
 * for 15 minutes; the account itself is locked only after twenty from anywhere, so a stranger who
 * knows an address can no longer keep its owner out by typing five wrong passwords.
 */
export const ACCOUNT_LIMITS = { perAddress: 5, perAccount: 20, minutes: 15 } as const;
const ACCOUNT_KIND = "login-account";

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

const accountKey = (userId: string, ip: string | null) => `${userId}|${ip ?? "unknown"}`;
const since = () => new Date(Date.now() - ACCOUNT_LIMITS.minutes * 60_000);

/** True when this address has failed too often on this account lately. */
export async function isAccountThrottled(userId: string, ip: string | null) {
  const count = await db.authAttempt.count({ where: { kind: ACCOUNT_KIND, ip: accountKey(userId, ip), createdAt: { gt: since() } } });
  return count >= ACCOUNT_LIMITS.perAddress;
}

/** Records a failed sign-in on the account; true when the account should now be locked. */
export async function recordAccountFailure(userId: string, ip: string | null) {
  await db.authAttempt.create({ data: { kind: ACCOUNT_KIND, ip: accountKey(userId, ip) } });
  const all = await db.authAttempt.count({ where: { kind: ACCOUNT_KIND, ip: { startsWith: `${userId}|` }, createdAt: { gt: since() } } });
  return all >= ACCOUNT_LIMITS.perAccount;
}

/** A successful sign-in (or a new password) forgets the account's failures. */
export async function clearAccountFailures(userId: string) {
  await db.authAttempt.deleteMany({ where: { kind: ACCOUNT_KIND, ip: { startsWith: `${userId}|` } } });
}

/**
 * Phase 164: wrong two-factor codes (app or recovery) for one account, from anywhere. Five in 15
 * minutes stop code checks for that account until the window passes; a million six-digit codes
 * cannot be walked through five at a time.
 */
export const CODE_LIMITS = { perAccount: 5, minutes: 15 } as const;
const CODE_KIND = "login-code";

export async function isCodeThrottled(userId: string) {
  const count = await db.authAttempt.count({ where: { kind: CODE_KIND, ip: userId, createdAt: { gt: new Date(Date.now() - CODE_LIMITS.minutes * 60_000) } } });
  return count >= CODE_LIMITS.perAccount;
}

export async function recordCodeFailure(userId: string) {
  await db.authAttempt.create({ data: { kind: CODE_KIND, ip: userId } });
}

export async function clearCodeFailures(userId: string) {
  await db.authAttempt.deleteMany({ where: { kind: CODE_KIND, ip: userId } });
}

/** Worker housekeeping: attempts older than a day no longer matter. */
export async function purgeAttempts(now = new Date()) {
  const { count } = await db.authAttempt.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 24 * 3600_000) } } });
  return count;
}
