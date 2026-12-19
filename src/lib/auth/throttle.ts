// Per-IP throttling for sign-in and password reset requests, stored in the database so it
// holds across several web server processes. The per-account limits (below) stop guessing one
// password; the per-address limit stops one address spraying many accounts or reset emails.
import { db } from "@/lib/db";
import { throttleKey } from "./client-ip";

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

/**
 * True when the address has used up its attempts for this kind. SEC-32: with no address known
 * (no proxy of ours in front, or a misconfigured one) there is no address to count, and one
 * bucket shared by every visitor would let anyone stop everyone signing in or resetting: then
 * only the per-account limits apply (sign-in: 5 per address and 20 in all; reset mails: 3 per
 * account in 15 minutes).
 */
export async function isThrottled(kind: AttemptKind, ip: string | null) {
  if (ip === null) return false;
  const { max, minutes } = LIMITS[kind];
  const count = await db.authAttempt.count({ where: { kind, ip: throttleKey(ip), createdAt: { gt: new Date(Date.now() - minutes * 60_000) } } });
  return count >= max;
}

export async function recordAttempt(kind: AttemptKind, ip: string | null) {
  if (ip === null) return;
  await db.authAttempt.create({ data: { kind, ip: throttleKey(ip) } });
}

/** An account's failures from one address (an IPv6 address by its /64, SEC-32). */
const accountKey = (userId: string, ip: string | null) => `${userId}|${ip === null ? "unknown" : throttleKey(ip)}`;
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
 * minutes stop code checks for that account for a while; a million six-digit codes cannot be
 * walked through five at a time.
 *
 * SEC-30: each time the limit is reached a hold starts, and every further hold within a day lasts
 * four times longer (15 minutes, 1 hour, 4 hours, 16 hours, then a day), so guessing slows to a few
 * codes a day. Only codes typed after a hold began count towards the next one. A day after the
 * last hold the account starts afresh (purgeAttempts removes the rows).
 */
export const CODE_LIMITS = { perAccount: 5, minutes: 15, growth: 4, maxMinutes: 24 * 60 } as const;
const CODE_KIND = "login-code";
const HOLD_KIND = "login-code-hold";
const DAY_MS = 24 * 3600_000;

/** How long the n-th hold within a day lasts, in minutes. */
export function holdMinutes(n: number) {
  return Math.min(CODE_LIMITS.minutes * CODE_LIMITS.growth ** Math.max(0, n - 1), CODE_LIMITS.maxMinutes);
}

async function holdsToday(userId: string, now: number) {
  return db.authAttempt.findMany({ where: { kind: HOLD_KIND, ip: userId, createdAt: { gt: new Date(now - DAY_MS) } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
}

/** Whole minutes until codes are checked again for this account; 0 when they are checked now. */
export async function codeHoldMinutes(userId: string, now = Date.now()) {
  const holds = await holdsToday(userId, now);
  const last = holds.at(-1);
  if (last) {
    const until = last.createdAt.getTime() + holdMinutes(holds.length) * 60_000;
    if (until > now) return Math.ceil((until - now) / 60_000);
  }
  // No hold on: the limit itself still applies (two wrong codes at the same moment can both
  // pass the check above before either is counted).
  const count = await failuresSince(userId, now, last?.createdAt);
  return count >= CODE_LIMITS.perAccount ? CODE_LIMITS.minutes : 0;
}

export async function isCodeThrottled(userId: string) {
  return (await codeHoldMinutes(userId)) > 0;
}

function failuresSince(userId: string, now: number, lastHold?: Date) {
  const windowStart = now - CODE_LIMITS.minutes * 60_000;
  const from = lastHold && lastHold.getTime() > windowStart ? lastHold : new Date(windowStart);
  return db.authAttempt.count({ where: { kind: CODE_KIND, ip: userId, createdAt: { gt: from } } });
}

/**
 * Counts a wrong code (or a wrong password where the code limit guards it). When this one reaches
 * the limit a hold starts: the result says how long it lasts and how many holds there were today,
 * so the owner can be told once per hold rather than once per guess.
 */
export async function recordCodeFailure(userId: string): Promise<{ held: false } | { held: true; minutes: number; holds: number }> {
  await db.authAttempt.create({ data: { kind: CODE_KIND, ip: userId } });
  const now = Date.now();
  const holds = await holdsToday(userId, now);
  const last = holds.at(-1);
  if (last && last.createdAt.getTime() + holdMinutes(holds.length) * 60_000 > now) return { held: false };
  if ((await failuresSince(userId, now, last?.createdAt)) < CODE_LIMITS.perAccount) return { held: false };
  await db.authAttempt.create({ data: { kind: HOLD_KIND, ip: userId } });
  return { held: true, minutes: holdMinutes(holds.length + 1), holds: holds.length + 1 };
}

/** A right code, a password reset by link or an administrator's reset forgets the failures and holds. */
export async function clearCodeFailures(userId: string) {
  await db.authAttempt.deleteMany({ where: { kind: { in: [CODE_KIND, HOLD_KIND] }, ip: userId } });
}

/** "15 minutes", "4 hours", "1 day": a hold's length as people say it. */
export function waitText(minutes: number) {
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"}`;
  return "1 day";
}

/** Worker housekeeping: attempts older than a day no longer matter. */
export async function purgeAttempts(now = new Date()) {
  const { count } = await db.authAttempt.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 24 * 3600_000) } } });
  return count;
}
