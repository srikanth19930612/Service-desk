// How long a sign-in lasts. In a file of their own so that what reports them (the evidence pack)
// reads the same numbers the session code uses, without loading the session code.

// Phase 503: the numbers are a setting (Setup > Sign-in and file rules), within the bounds it allows.
import { getSetting } from "@/lib/settings";

/** Signed out after idleMs without activity, and at most maxMs after signing in, however active. */
export async function sessionLimits() {
  const { idleHours, maxDays } = await getSetting("signInRules");
  return { idleHours, maxDays, idleMs: idleHours * 3_600_000, maxMs: maxDays * 86_400_000 };
}

/**
 * Whether a sign-in has ended. The end kept with it was set by the rule of its last activity, so a rule
 * made shorter since is asked too: it holds for the people signed in now, not only from the next sign-in.
 */
export function sessionOver(s: { expiresAt: Date; createdAt: Date; lastSeenAt: Date }, limits: { idleMs: number; maxMs: number }, now = Date.now()): boolean {
  return s.expiresAt.getTime() < now || now - s.lastSeenAt.getTime() > limits.idleMs || now - s.createdAt.getTime() > limits.maxMs;
}