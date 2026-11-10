// The client address behind our reverse proxies. Pure, so it can be unit tested.

/**
 * How many proxies of ours stand in front of the app: TRUSTED_PROXY_COUNT, or by default one in
 * production (Caddy) and none elsewhere (`next dev` is reached directly, so any X-Forwarded-For
 * there was written by the client; Phase 161, SEC-11).
 */
export function trustedProxyCount(env: Record<string, string | undefined> = process.env) {
  const raw = env.TRUSTED_PROXY_COUNT?.trim();
  if (raw === undefined || raw === "") return env.NODE_ENV === "production" ? 1 : 0;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : 1;
}

/**
 * The client address from X-Forwarded-For. Only the hops added by our own proxies can be
 * trusted (a client can send any X-Forwarded-For it likes), so with `trustedProxies` proxies in
 * front, the client is that many entries from the right. With none in front the header is the
 * client's own word, so there is no address. Returns null without the header.
 */
export function clientIp(forwardedFor: string | null | undefined, trustedProxies = trustedProxyCount()) {
  if (trustedProxies === 0) return null;
  const hops = (forwardedFor ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  if (hops.length === 0) return null;
  const n = Number.isInteger(trustedProxies) && trustedProxies > 0 ? trustedProxies : 1;
  return hops[Math.max(0, hops.length - n)].slice(0, 64);
}
