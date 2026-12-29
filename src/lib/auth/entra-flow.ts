// Phase 162: what happens when Microsoft sends the browser back (/auth/entra/callback), apart
// from the cookies and the redirect, so it can be tested without a browser.
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { safeLocalPath } from "@/lib/safe-redirect";
import { openSecret, sealSecret } from "@/lib/secret-box";
import { authorizeUrl, ENTRA_COOKIE_MINUTES, EntraError, pkcePair, randomToken, redeemCode, sameText, verifyIdToken, type EntraClaims, type EntraConfig } from "./entra";
import { accountForEntra, linkEntraToUser } from "./entra-account";

/**
 * `link`: the desk account that started a link from My account (SEC-21), not a sign-in.
 * `confirm`: the desk account whose owner proves with Microsoft that it is them (Phase 515).
 */
type Pending = { state: string; nonce: string; verifier: string; next: string | null; at: number; link?: string; confirm?: string };

/** How far Microsoft's clock and this one may differ when a sign-in is judged new. Not more: a sign-in this much older passes too. */
const FRESH_SKEW_MS = 60_000;

/**
 * Starts a sign-in (or, with `link`, a link from My account; with `confirm`, a confirmation there):
 * the sealed cookie for the callback, and the address at Microsoft to send the browser to.
 */
export function beginEntra(config: EntraConfig, o: { next: string | null; link?: string; confirm?: { id: string; email: string } }) {
  const { verifier, challenge } = pkcePair();
  const state = randomToken();
  const nonce = randomToken();
  const pending: Pending = { state, nonce, verifier, next: o.next, at: Date.now(), ...(o.link ? { link: o.link } : {}), ...(o.confirm ? { confirm: o.confirm.id } : {}) };
  return { cookie: sealSecret(JSON.stringify(pending)), url: authorizeUrl(config, { state, nonce, challenge, again: o.confirm?.email }) };
}

/** Options for the cookie `beginEntra` seals. */
export const entraCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  // Lax: sent when Microsoft sends the browser back here with a top-level GET.
  sameSite: "lax" as const,
  path: "/auth/entra",
  maxAge: ENTRA_COOKIE_MINUTES * 60,
});

/** The sign-in started here, read back from its sealed cookie; null when missing, forged or stale. */
export function pendingSignIn(cookie: string | undefined, now = Date.now()): Pending | null {
  if (!cookie) return null;
  try {
    const p = JSON.parse(openSecret(cookie)) as Pending;
    if (typeof p.state !== "string" || typeof p.nonce !== "string" || typeof p.verifier !== "string" || typeof p.at !== "number") return null;
    if (p.link !== undefined && typeof p.link !== "string") return null;
    if (p.confirm !== undefined && typeof p.confirm !== "string") return null;
    // The cookie's own lifetime is set too, but a copy must not work for longer either.
    if (now - p.at > ENTRA_COOKIE_MINUTES * 60_000 || p.at > now + 60_000) return null;
    return p;
  } catch {
    return null;
  }
}

/**
 * Phase 515: whether this answer proves that the owner of the desk account is at the browser now.
 * It must name the Microsoft user linked to the account, and that user must really have signed in
 * since the start: a browser still signed in at Microsoft gets a new token without being asked
 * (prompt=login is only a wish, in an address the browser can change), so its issue time proves
 * nothing. Only the signed auth_time does.
 */
async function confirmOwner(claims: EntraClaims, pending: Pending, userId: string, now = Date.now()) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, entraOid: true } });
  // The email too: anyone at a session left open can link a Microsoft account of their own to it.
  if (!user?.entraOid || user.entraOid.toLowerCase() !== claims.oid || claims.username !== user.email.toLowerCase()) throw new EntraError("other_account", "Signed in at Microsoft as another user than the account's.");
  if (claims.authTime === null) throw new EntraError("no_auth_time", "The token has no auth_time: add it as an optional claim of the ID token in the app registration.");
  const at = claims.authTime * 1000;
  if (at < pending.at - FRESH_SKEW_MS || at > now + FRESH_SKEW_MS) throw new EntraError("not_fresh", `Signed in at Microsoft at ${new Date(at).toISOString()}, not since ${new Date(pending.at).toISOString()}.`);
}

/**
 * Checks Microsoft's answer against the sign-in started here, redeems the code, checks the ID
 * token and finds the account. Throws EntraError with a fixed code; Microsoft's own error text is
 * never shown, only written to the audit trail by the caller.
 */
export async function completeEntraSignIn(
  query: URLSearchParams,
  cookie: string | undefined,
  config: (EntraConfig & { createUsers: boolean }) | null,
  ip: string | null,
  /** The desk account signed in in this browser, for a link or a confirmation started from My account. */
  sessionUserId: string | null = null,
) {
  const pending = pendingSignIn(cookie);
  if (!config) throw new EntraError("config");
  if (!pending) throw new EntraError("state", "No sign-in was started from this browser, or it is older than 10 minutes.");
  const state = query.get("state") ?? "";
  if (!sameText(state, pending.state)) throw new EntraError("state", "The state does not match the sign-in started here.");
  if (query.get("error")) throw new EntraError("cancelled", `${query.get("error")}: ${(query.get("error_description") ?? "").split("\n")[0].slice(0, 200)}`);
  const code = query.get("code");
  if (!code) throw new EntraError("cancelled", "No code came back.");

  const idToken = await redeemCode(config, code, pending.verifier);
  const claims = await verifyIdToken(idToken, config, pending.nonce);
  if (pending.confirm) {
    // Signs nobody in and links nothing: it only says that this account's owner is here.
    if (pending.confirm !== sessionUserId) throw new EntraError("state", "The confirmation was started by another account, or it signed out.");
    await confirmOwner(claims, pending, pending.confirm);
    return { id: pending.confirm, confirm: true as const };
  }
  if (pending.link) {
    // Only the account that started the link, still signed in here, is linked.
    if (pending.link !== sessionUserId) throw new EntraError("state", "The link was started by another account, or it signed out.");
    const account = await linkEntraToUser(claims, pending.link);
    return { ...account, confirm: false as const, link: true as const, next: "/account" };
  }
  const account = await accountForEntra(claims, { createUsers: config.createUsers });
  await audit({ actorId: account.id, action: "login.entra", entityType: "User", entityId: account.id, ipAddress: ip, changes: account.created ? { created: true } : account.linked ? { linked: true } : undefined });
  return { ...account, confirm: false as const, link: false as const, next: safeLocalPath(pending.next) };
}
