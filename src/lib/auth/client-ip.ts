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

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/**
 * SEC-32: the key an address is counted under by the sign-in and reset limits. One IPv6 host
 * (or household) is normally given a whole /64 and can use any address in it, so IPv6 addresses
 * count by their /64; IPv4-mapped IPv6 addresses count as the IPv4 address. Anything that does
 * not parse is counted as written. Audit entries and sessions keep the full address.
 */
export function throttleKey(ip: string): string {
  let a = ip.trim().toLowerCase();
  if (a.startsWith("[")) a = a.slice(1, a.includes("]") ? a.indexOf("]") : undefined);
  if (a.includes("%")) a = a.slice(0, a.indexOf("%"));
  if (!a.includes(":")) return a;
  // An IPv4 tail (::1.2.3.4) as the two groups it stands for.
  const tail = a.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (tail && IPV4.test(tail[2])) {
    const p = tail[2].split(".").map(Number);
    a = `${tail[1]}${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  const halves = a.split("::");
  if (halves.length > 2) return ip;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
  if (fill < 0 || (halves.length === 2 && fill === 0)) return ip;
  const groups = [...head, ...Array<string>(fill).fill("0"), ...rest];
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return ip;
  const n = groups.map((g) => parseInt(g, 16));
  // ::ffff:192.0.2.1 is an IPv4 client: counted as that address.
  if (n.slice(0, 5).every((g) => g === 0) && n[5] === 0xffff) return [n[6] >> 8, n[6] & 255, n[7] >> 8, n[7] & 255].join(".");
  return `${n
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;
}
