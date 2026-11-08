// Phase 162: what happens when Microsoft sends the browser back (/auth/entra/callback), apart
// from the cookies and the redirect, so it can be tested without a browser.
import { audit } from "@/lib/audit";
import { safeLocalPath } from "@/lib/safe-redirect";
import { openSecret } from "@/lib/secret-box";
import { ENTRA_COOKIE_MINUTES, EntraError, redeemCode, sameText, verifyIdToken, type EntraConfig } from "./entra";
import { accountForEntra } from "./entra-account";

type Pending = { state: string; nonce: string; verifier: string; next: string | null; at: number };

/** The sign-in started here, read back from its sealed cookie; null when missing, forged or stale. */
export function pendingSignIn(cookie: string | undefined, now = Date.now()): Pending | null {
  if (!cookie) return null;
  try {
    const p = JSON.parse(openSecret(cookie)) as Pending;
    if (typeof p.state !== "string" || typeof p.nonce !== "string" || typeof p.verifier !== "string" || typeof p.at !== "number") return null;
    // The cookie's own lifetime is set too, but a copy must not work for longer either.
    if (now - p.at > ENTRA_COOKIE_MINUTES * 60_000 || p.at > now + 60_000) return null;
    return p;
  } catch {
    return null;
  }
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
  const account = await accountForEntra(claims, { createUsers: config.createUsers });
  await audit({ actorId: account.id, action: "login.entra", entityType: "User", entityId: account.id, ipAddress: ip, changes: account.created ? { created: true } : account.linked ? { linked: true } : undefined });
  return { ...account, next: safeLocalPath(pending.next) };
}
