// Phase 162: signing in with Microsoft Entra ID (OpenID Connect, authorization code flow with a
// client secret and PKCE). One organisation only: the tenant is a GUID, so the issuer and the
// tenant of every ID token can be checked exactly. The token is checked here (RS256 signature
// against the tenant's published keys, issuer, audience, tenant, times, nonce), then matched to
// a desk account by the user's object ID, which never changes or comes back for someone else.
// See docs/MICROSOFT-ENTRA-SIGN-IN.md.
import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify, type JsonWebKey } from "node:crypto";
import { graphEndpoints } from "@/lib/mail/graph";

export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIMEOUT_MS = 15_000;
/** Clock difference tolerated between this server and Microsoft's. */
const SKEW_S = 300;

/** The short cookie that carries one sign-in's state, nonce and PKCE verifier. */
export const ENTRA_COOKIE = "sd_entra";
export const ENTRA_COOKIE_MINUTES = 10;

export type EntraConfig = { tenant: string; clientId: string; secret: string; redirectUri: string };

/** Why a sign-in failed, as a fixed code: the login page turns it into its own words. */
export type EntraFailure = "cancelled" | "state" | "config" | "token" | "guest" | "no_account" | "disabled" | "linked_elsewhere" | "link_needed" | "oid_taken" | "unavailable" | "no_auth_time" | "not_fresh" | "other_account";

export class EntraError extends Error {
  constructor(
    readonly code: EntraFailure,
    detail?: string,
  ) {
    super(detail ?? code);
    this.name = "EntraError";
  }
}

export const ENTRA_FAILURE_TEXT: Record<EntraFailure, string> = {
  cancelled: "Sign-in with Microsoft was cancelled or refused.",
  state: "That sign-in link has expired or was not started here. Try again.",
  config: "Sign-in with Microsoft is not set up correctly. Ask your administrator.",
  token: "Microsoft's answer could not be verified. Try again, or ask your administrator.",
  guest: "Guest accounts cannot sign in here. Use your organisation's own account.",
  no_account: "Your Microsoft account has no account in this service desk. Ask your administrator to add you.",
  disabled: "Your service desk account is turned off. Ask your administrator.",
  linked_elsewhere: "This service desk account belongs to another Microsoft account. Ask your administrator.",
  link_needed: "Sign in with your password first, then link your Microsoft account in My account. Technician and administrator accounts are not linked automatically.",
  oid_taken: "That Microsoft account is already linked to another service desk account. Ask your administrator.",
  unavailable: "Microsoft could not be reached. Try again in a moment.",
  // Phase 515: only when confirming with Microsoft in My account.
  no_auth_time: "Microsoft did not say when you signed in, so this cannot confirm that it is you. Use your service desk password instead, and tell your administrator.",
  not_fresh: "Microsoft did not ask you to sign in again. Try again and sign in there, or use your service desk password instead.",
  other_account: "That is not the Microsoft account of this service desk account. Sign in at Microsoft with the same email address, or use your service desk password instead.",
};

const b64url = (b: Buffer) => b.toString("base64url");

/** A PKCE pair (RFC 7636, S256). */
export function pkcePair() {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

export const randomToken = () => b64url(randomBytes(32));

/** Constant-time comparison of two strings (state, nonce). */
export function sameText(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const base = (c: Pick<EntraConfig, "tenant">) => `${graphEndpoints().login}/${encodeURIComponent(c.tenant)}`;
export const expectedIssuer = (c: Pick<EntraConfig, "tenant">) => `${graphEndpoints().login}/${c.tenant.toLowerCase()}/v2.0`;

/** Where the browser is sent to sign in. `again`: the user name Microsoft asks to sign in once more, even when the browser is still signed in there. */
export function authorizeUrl(c: EntraConfig, p: { state: string; nonce: string; challenge: string; again?: string }) {
  const u = new URL(`${base(c)}/oauth2/v2.0/authorize`);
  u.search = new URLSearchParams({
    client_id: c.clientId,
    response_type: "code",
    redirect_uri: c.redirectUri,
    // The default response mode (query): a form_post answer would arrive as a cross-site POST,
    // which does not carry the SameSite=Lax cookie that holds the state.
    scope: "openid profile",
    state: p.state,
    nonce: p.nonce,
    code_challenge: p.challenge,
    code_challenge_method: "S256",
    ...(p.again ? { prompt: "login", login_hint: p.again } : { prompt: "select_account" }),
  }).toString();
  return u.toString();
}

/** Exchanges the code for tokens at the token endpoint; returns the ID token. */
export async function redeemCode(c: EntraConfig, code: string, verifier: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${base(c)}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", client_id: c.clientId, client_secret: c.secret, code, redirect_uri: c.redirectUri, code_verifier: verifier, scope: "openid profile" }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new EntraError("unavailable", String((err as Error).message ?? err));
  }
  const body = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !body.id_token) {
    // invalid_client: a wrong or expired secret; the rest is a refused or replayed code.
    const code = body.error === "invalid_client" || body.error === "unauthorized_client" ? "config" : "token";
    throw new EntraError(code, `${body.error ?? `HTTP ${res.status}`}: ${(body.error_description ?? "").split("\n")[0].slice(0, 300)}`);
  }
  return body.id_token;
}

type Jwk = JsonWebKey & { kid?: string; kty?: string; use?: string };
const keyCache = new Map<string, { keys: Jwk[]; fetched: number }>();

/** Forgets the cached signing keys (tests, and a changed tenant or application). */
export function forgetEntraKeys() {
  keyCache.clear();
}

async function signingKeys(c: EntraConfig, refresh: boolean): Promise<Jwk[]> {
  const id = `${c.tenant}|${c.clientId}`;
  const hit = keyCache.get(id);
  // Microsoft rotates its keys; a day-old copy is fetched again, and so is one missing a kid.
  if (hit && !refresh && Date.now() - hit.fetched < 24 * 3600_000) return hit.keys;
  let res: Response;
  try {
    // appid: apps with claims mapping sign with their own keys, published under this address.
    res = await fetch(`${base(c)}/discovery/v2.0/keys?appid=${encodeURIComponent(c.clientId)}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new EntraError("unavailable", String((err as Error).message ?? err));
  }
  if (!res.ok) throw new EntraError("unavailable", `Signing keys: HTTP ${res.status}`);
  const keys = (((await res.json()) as { keys?: Jwk[] }).keys ?? []).filter((k) => k.kty === "RSA");
  keyCache.set(id, { keys, fetched: Date.now() });
  return keys;
}

/** `authTime`: when the person last really signed in at Microsoft, in seconds; null unless the app registration adds the claim. */
export type EntraClaims = { oid: string; tid: string; name: string | null; username: string | null; authTime: number | null };

function part(s: string) {
  try {
    return JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new EntraError("token", "The ID token is not readable.");
  }
}

/** Checks an ID token and returns who signed in; throws EntraError("token" | "guest"). */
export async function verifyIdToken(idToken: string, c: EntraConfig, nonce: string, now = Date.now()): Promise<EntraClaims> {
  const pieces = idToken.split(".");
  if (pieces.length !== 3) throw new EntraError("token", "Not a signed token.");
  const [h, p, s] = pieces;
  const header = part(h);
  // RS256 only: never "none", never a shared-secret algorithm an attacker could forge.
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new EntraError("token", `Signature algorithm ${String(header.alg)} is not accepted.`);
  let key = (await signingKeys(c, false)).find((k) => k.kid === header.kid);
  if (!key) key = (await signingKeys(c, true)).find((k) => k.kid === header.kid);
  if (!key) throw new EntraError("token", "Signed with an unknown key.");
  const signed = verify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key: key as JsonWebKey, format: "jwk" }), Buffer.from(s, "base64url"));
  if (!signed) throw new EntraError("token", "The signature does not match.");

  const claims = part(p);
  const nowS = Math.floor(now / 1000);
  const iss = expectedIssuer(c);
  if (claims.iss !== iss) throw new EntraError("token", "Issued by another tenant or endpoint.");
  if (claims.aud !== c.clientId) throw new EntraError("token", "Issued for another application.");
  if (String(claims.tid ?? "").toLowerCase() !== c.tenant.toLowerCase()) throw new EntraError("token", "Issued in another tenant.");
  if (typeof claims.exp !== "number" || claims.exp + SKEW_S < nowS) throw new EntraError("token", "The token has expired.");
  if (typeof claims.nbf === "number" && claims.nbf - SKEW_S > nowS) throw new EntraError("token", "The token is not valid yet.");
  if (typeof claims.nonce !== "string" || !sameText(claims.nonce, nonce)) throw new EntraError("token", "The token was not issued for this sign-in.");
  if (typeof claims.oid !== "string" || !GUID.test(claims.oid)) throw new EntraError("token", "The token names no user object.");
  // A guest is authenticated by another organisation (idp differs from the issuer): its claims
  // say nothing this tenant vouches for, so it never signs in here.
  if (typeof claims.idp === "string" && claims.idp !== iss) throw new EntraError("guest");
  return {
    oid: claims.oid.toLowerCase(),
    tid: String(claims.tid).toLowerCase(),
    name: typeof claims.name === "string" ? claims.name.slice(0, 200) : null,
    username: typeof claims.preferred_username === "string" ? claims.preferred_username.trim().toLowerCase().slice(0, 320) : null,
    authTime: typeof claims.auth_time === "number" ? claims.auth_time : null,
  };
}
