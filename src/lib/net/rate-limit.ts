// SEC-37: a ceiling on requests, checked in the proxy before anything else runs. It is far above
// what people do and is there for a script that floods the desk from one address; sign-in and
// password reset have their own, much lower limits (lib/auth/throttle.ts).
//
// Counted in memory, a minute at a time: no database work for a request that is refused, and nothing
// to clean up. A whole office may share one address, so a signed-in session is counted on its own.
// A session is one the app itself has accepted lately, not just any cookie: otherwise a new made-up
// cookie with each request would never be counted.
type Env = Record<string, string | undefined>;

export const DEFAULT_PER_MINUTE = 600;
/** A signed-in session may make this many times more: pages fetch what they link to ahead of time. */
export const SESSION_FACTOR = 5;
const MINUTE = 60_000;
/** How long after the app last accepted it a session is still counted on its own. */
const SESSION_MS = 10 * MINUTE;
/** The most addresses counted in one minute; beyond it new ones pass uncounted rather than fill the memory. */
export const MAX_KEYS = 50_000;

type State = { minute: number; counts: Map<string, number>; sessions: Map<string, number> };

// The proxy and the pages are separate bundles in one process: they meet here.
const KEY = Symbol.for("servicedesk.rate-limit");
const shared = globalThis as unknown as Record<symbol, State | undefined>;
const state = (): State => (shared[KEY] ??= { minute: 0, counts: new Map(), sessions: new Map() });

export const validRateLimit = (raw: string) => /^\d{1,7}$/.test(raw.trim());

/** Requests a minute from one address (RATE_LIMIT_PER_MINUTE); 0 turns the limit off. */
export function perMinute(env: Env = process.env): number {
  const raw = env.RATE_LIMIT_PER_MINUTE?.trim();
  return raw && validRateLimit(raw) ? Number(raw) : DEFAULT_PER_MINUTE;
}

/** The app accepted this session just now (by the hash of its token). */
export function sessionSeen(hash: string, now = Date.now()) {
  state().sessions.set(hash, now);
}

/**
 * Counts one request. `address` is the visitor's, or null when not known (then only sessions are
 * counted: one count shared by everyone would let anyone stop everyone, as SEC-32). Returns null
 * when it may go on, or the seconds to wait and whether this is the first one refused this minute.
 */
export function overLimit(who: { address: string | null; session: string | null }, env: Env = process.env, now = Date.now()): { wait: number; first: boolean } | null {
  const limit = perMinute(env);
  if (limit === 0) return null;
  const s = state();
  const minute = Math.floor(now / MINUTE);
  if (s.minute !== minute) {
    s.minute = minute;
    s.counts.clear();
    for (const [hash, at] of s.sessions) if (now - at > SESSION_MS) s.sessions.delete(hash);
  }
  const known = who.session !== null && s.sessions.has(who.session);
  const key = known ? `s:${who.session}` : who.address === null ? null : `a:${who.address}`;
  if (key === null) return null;
  const before = s.counts.get(key);
  if (before === undefined && s.counts.size >= MAX_KEYS) return null;
  const count = (before ?? 0) + 1;
  s.counts.set(key, count);
  const max = known ? limit * SESSION_FACTOR : limit;
  return count > max ? { wait: Math.max(1, Math.ceil(((minute + 1) * MINUTE - now) / 1000)), first: count === max + 1 } : null;
}

/** For tests. */
export const resetRateLimit = () => void (shared[KEY] = undefined);
