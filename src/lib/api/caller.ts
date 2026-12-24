// Phase 426: who is calling the API. Every route under /api/v1 starts here: the proxy lets these
// addresses through without the sign-in cookie, so the key is the only thing that opens them.
// A session cookie is never read here: a page in someone's browser cannot use the API as them.
import { clientIp, throttleKey } from "@/lib/auth/client-ip";
import { hashToken } from "@/lib/auth/session-token";
import { toCurrentUser, USER_CONTEXT_INCLUDE, type CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import type { Actor } from "@/lib/requests/service";
import { bearerKey, keyState, type ApiScope } from "./keys";
import { countWrongKey, keyOverLimit, wrongKeyBlocked } from "./limits";
import { apiError } from "./respond";

export type ApiCaller = {
  keyId: string;
  keyName: string;
  prefix: string;
  scopes: string[];
  /** The technician the key acts as, with their rights as they are now. */
  user: CurrentUser;
  actor: Actor;
  ip: string | null;
};

const UNAUTHORIZED = () =>
  apiError(401, "unauthorized", 'Send a valid key in the header "Authorization: Bearer <key>".', { headers: { "WWW-Authenticate": 'Bearer realm="service desk API"' } });

/**
 * The caller, or the answer to send instead. `scope` is what the route needs (null: any valid key).
 * A wrong, revoked or ended key gets the same 401, so a caller cannot tell which keys once existed.
 */
export async function apiCaller(request: Request, scope: ApiScope | null): Promise<ApiCaller | Response> {
  const ip = clientIp(request.headers.get("x-forwarded-for"));
  // Without a known address nothing is counted: one count shared by everyone would let anyone stop everyone (SEC-32).
  const address = ip ? throttleKey(ip) : null;
  const blocked = address ? wrongKeyBlocked(address) : null;
  if (blocked) return apiError(429, "too_many_attempts", "Too many calls without a valid key. Wait a minute and try again.", { headers: { "Retry-After": String(blocked) } });

  const key = bearerKey(request.headers.get("authorization"));
  const row = key ? await db.apiKey.findUnique({ where: { hash: hashToken(key) } }) : null;
  if (!row || keyState(row) !== "active") {
    if (address) countWrongKey(address);
    return UNAUTHORIZED();
  }
  const wait = keyOverLimit(row.id);
  if (wait) return apiError(429, "rate_limited", "This key has made too many calls this minute.", { headers: { "Retry-After": String(wait) } });

  // The person may be one who never signs in themself (sign-in off): they must still be an active technician.
  const person = await db.user.findUnique({ where: { id: row.userId }, include: USER_CONTEXT_INCLUDE });
  if (!person || !person.isActive || person.userType !== "TECHNICIAN") {
    return apiError(403, "forbidden", "The person this key acts as is no longer an active technician.");
  }
  if (scope && !row.scopes.includes(scope)) return apiError(403, "forbidden", `This key may not do this: it needs "${scope}".`);

  // Last use is kept to the minute, so a busy key does not write on every call.
  const now = new Date();
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > 60_000 || row.lastUsedIp !== ip) {
    await db.apiKey.updateMany({ where: { id: row.id }, data: { lastUsedAt: now, lastUsedIp: ip } });
  }
  const user = toCurrentUser(person);
  return { keyId: row.id, keyName: row.name, prefix: row.prefix, scopes: row.scopes, user, actor: { id: user.id, name: user.name, type: "user" }, ip };
}
