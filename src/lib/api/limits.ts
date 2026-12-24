// Phase 426: two ceilings of the API's own, on top of the proxy's (SEC-37). Counted in memory, a
// minute at a time, like the proxy's: a refused call costs no database work.
//  - calls with one key (API_RATE_PER_MINUTE, default 120; 0 turns it off);
//  - calls with a wrong or missing key from one address (20 a minute), so guessing is slow and quiet.
type Env = Record<string, string | undefined>;

export const DEFAULT_KEY_PER_MINUTE = 120;
export const WRONG_KEY_PER_MINUTE = 20;
const MINUTE = 60_000;
const MAX_ENTRIES = 20_000;

type State = { minute: number; keys: Map<string, number>; wrong: Map<string, number> };
const KEY = Symbol.for("servicedesk.api-limits");
const shared = globalThis as unknown as Record<symbol, State | undefined>;

function state(now: number): State {
  const s = (shared[KEY] ??= { minute: 0, keys: new Map(), wrong: new Map() });
  const minute = Math.floor(now / MINUTE);
  if (s.minute !== minute) {
    s.minute = minute;
    s.keys.clear();
    s.wrong.clear();
  }
  return s;
}

export function keyPerMinute(env: Env = process.env): number {
  const raw = env.API_RATE_PER_MINUTE?.trim();
  return raw && /^\d{1,6}$/.test(raw) ? Number(raw) : DEFAULT_KEY_PER_MINUTE;
}

const wait = (now: number) => Math.max(1, Math.ceil(((Math.floor(now / MINUTE) + 1) * MINUTE - now) / 1000));

/** Counts one call with a key. Returns the seconds to wait when it is over the ceiling, else null. */
export function keyOverLimit(keyId: string, env: Env = process.env, now = Date.now()): number | null {
  const limit = keyPerMinute(env);
  if (limit === 0) return null;
  const s = state(now);
  const count = (s.keys.get(keyId) ?? 0) + 1;
  s.keys.set(keyId, count);
  return count > limit ? wait(now) : null;
}

/** Whether this address has already sent too many wrong keys this minute (seconds to wait, or null). */
export function wrongKeyBlocked(address: string, now = Date.now()): number | null {
  return (state(now).wrong.get(address) ?? 0) >= WRONG_KEY_PER_MINUTE ? wait(now) : null;
}

/** Counts one call with a wrong or missing key. */
export function countWrongKey(address: string, now = Date.now()) {
  const s = state(now);
  if (!s.wrong.has(address) && s.wrong.size >= MAX_ENTRIES) return;
  s.wrong.set(address, (s.wrong.get(address) ?? 0) + 1);
}

/** For tests. */
export const resetApiLimits = () => void (shared[KEY] = undefined);
