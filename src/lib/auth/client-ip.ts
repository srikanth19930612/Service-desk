// The client address behind our reverse proxies. Pure, so it can be unit tested.

/**
 * The client address from X-Forwarded-For. Only the hops added by our own proxies can be
 * trusted (a client can send any X-Forwarded-For it likes), so with `trustedProxies` proxies in
 * front, the client is that many entries from the right. Returns null without the header.
 */
export function clientIp(forwardedFor: string | null | undefined, trustedProxies = Number(process.env.TRUSTED_PROXY_COUNT ?? 1)) {
  const hops = (forwardedFor ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  if (hops.length === 0) return null;
  const n = Number.isInteger(trustedProxies) && trustedProxies > 0 ? trustedProxies : 1;
  return hops[Math.max(0, hops.length - n)].slice(0, 64);
}
