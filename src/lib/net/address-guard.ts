// Outgoing calls that an admin points somewhere (webhooks) must not reach this server or the
// network behind it (SEC-01, docs/security/2026-11-08-review.md). Host names are checked by the
// address they resolve to, at the moment of connecting, so a name that points inside (or a DNS
// answer that changes between a check and the call) is refused too.
import { BlockList, isIP, type LookupFunction } from "node:net";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";

const own = new BlockList();
own.addSubnet("127.0.0.0", 8, "ipv4");
own.addSubnet("0.0.0.0", 8, "ipv4");
own.addAddress("::1", "ipv6");
own.addAddress("::", "ipv6");

const internal = new BlockList();
for (const [net, bits] of [
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // carrier-grade NAT
  ["169.254.0.0", 16], // link-local, cloud metadata
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, broadcast
] as const)
  internal.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
  ["64:ff9b::", 96], // NAT64
  ["2001:db8::", 32], // documentation
] as const)
  internal.addSubnet(net, bits, "ipv6");
// SEC-36: Azure's own service for its machines. A public-looking address, answered by the host the
// server runs on, with the machine's configuration (as 169.254.169.254 does).
const AZURE_HOST = "168.63.129.16";
internal.addAddress(AZURE_HOST, "ipv4");

/** An IPv4 address carried in IPv6 (::ffff:a.b.c.d or ::ffff:hhhh:hhhh; with NAT64, 64:ff9b::), as IPv4; else null. */
function mappedV4(ip: string, nat64 = false): string | null {
  const m = (nat64 ? /^64:ff9b::(.+)$/i : /^::ffff:(?:0:)?(.+)$/i).exec(ip);
  if (!m) return null;
  if (isIP(m[1]) === 4) return m[1];
  const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(m[1]);
  if (!hex) return null;
  const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

export type AddressVerdict = "own" | "internal" | null;

/** Why an IP may not be called: this server's own address, an internal one, or null (fine). */
export function addressVerdict(address: string): AddressVerdict {
  const ip = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const v4 = mappedV4(ip);
  if (v4) return addressVerdict(v4);
  const family = isIP(ip);
  if (family === 0) return null;
  const type = family === 4 ? "ipv4" : "ipv6";
  if (own.check(ip, type)) return "own";
  if (internal.check(ip, type)) return "internal";
  return null;
}

/**
 * Hosts and networks the server configuration lets webhooks call although they are internal:
 * WEBHOOK_ALLOWED_HOSTS, comma separated host names and CIDR ranges (e.g. "intranet.example,
 * 10.20.0.0/16"). Kept out of Setup on purpose: only whoever runs the server may open this.
 */
export function allowedInternal(env: Record<string, string | undefined> = process.env) {
  const names = new Set<string>();
  const nets = new BlockList();
  for (const raw of (env.WEBHOOK_ALLOWED_HOSTS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)) {
    const [base, bits] = raw.split("/");
    const family = isIP(base);
    if (family && bits !== undefined && Number.isInteger(Number(bits))) nets.addSubnet(base, Number(bits), family === 4 ? "ipv4" : "ipv6");
    else if (family) nets.addAddress(base, family === 4 ? "ipv4" : "ipv6");
    else names.add(raw);
  }
  return {
    host: (host: string) => names.has(host.toLowerCase()),
    address: (ip: string) => {
      const plain = mappedV4(ip) ?? ip;
      const family = isIP(plain);
      return family !== 0 && nets.check(plain, family === 4 ? "ipv4" : "ipv6");
    },
  };
}

export const OWN_ADDRESS_MESSAGE = "Webhooks cannot call this server's own address.";
export const INTERNAL_ADDRESS_MESSAGE = "Webhooks cannot call an internal network address. The server configuration can allow it (WEBHOOK_ALLOWED_HOSTS).";

export class BlockedAddressError extends Error {
  constructor(verdict: Exclude<AddressVerdict, null>) {
    super(verdict === "own" ? OWN_ADDRESS_MESSAGE : INTERNAL_ADDRESS_MESSAGE);
    this.name = "BlockedAddressError";
  }
}

/** The message for a host that is a refused IP or a local name, before any lookup; else null. */
export function hostError(hostname: string, env: Record<string, string | undefined> = process.env): string | null {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const allow = allowedInternal(env);
  if (allow.host(host)) return null;
  if (host === "localhost" || host.endsWith(".localhost")) return OWN_ADDRESS_MESSAGE;
  const verdict = addressVerdict(host);
  if (!verdict || allow.address(host)) return null;
  return verdict === "own" ? OWN_ADDRESS_MESSAGE : INTERNAL_ADDRESS_MESSAGE;
}

/** Link-local ranges and the like, where clouds answer with the server's own credentials (169.254.169.254). */
const linkLocal = new BlockList();
linkLocal.addSubnet("169.254.0.0", 16, "ipv4");
linkLocal.addSubnet("fe80::", 10, "ipv6");
linkLocal.addAddress(AZURE_HOST, "ipv4");
linkLocal.addAddress("fd00:ec2::254", "ipv6");

export const MAIL_HOST_MESSAGE = "A mail server cannot be this server itself or a link-local address. The server configuration can allow it (WEBHOOK_ALLOWED_HOSTS).";

/** Whether a mail server may not be at this address: this server itself, or where a cloud answers. */
function mailAddressRefused(address: string, allow: ReturnType<typeof allowedInternal>): boolean {
  const ip = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const plain = mappedV4(ip) ?? mappedV4(ip, true) ?? ip;
  const family = isIP(plain);
  if (!family || allow.address(plain)) return false;
  return addressVerdict(plain) === "own" || linkLocal.check(plain, family === 4 ? "ipv4" : "ipv6");
}

/** MAIL_HOST_MESSAGE for an address, not a name, that a mail server may not have; else null. */
export function mailLiteralError(hostname: string, env: Record<string, string | undefined> = process.env): string | null {
  const allow = allowedInternal(env);
  return !allow.host(hostname.replace(/^\[|\]$/g, "")) && mailAddressRefused(hostname, allow) ? MAIL_HOST_MESSAGE : null;
}

/**
 * Phase 165 (SEC-16): a mail server set in Setup may be on the internal network (an on-site
 * Exchange is common), but in production not this machine or a link-local address, so "Test
 * connection" cannot probe the server itself or a cloud's metadata service. Names are checked by
 * every address they resolve to. Development keeps every address, for a local test mail server.
 * This is for the form; what counts is the same check at each connection (SEC-36, mailLookup).
 */
export async function mailHostError(hostname: string, env: Record<string, string | undefined> = process.env): Promise<string | null> {
  if (env.NODE_ENV !== "production") return null;
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const allow = allowedInternal(env);
  if (allow.host(host)) return null;
  if (host === "localhost" || host.endsWith(".localhost")) return MAIL_HOST_MESSAGE;
  let addresses: string[];
  if (isIP(host)) addresses = [host];
  else {
    try {
      addresses = (await dnsLookupAll(host)).map((a) => a.address);
    } catch {
      return null; // An unknown name fails when connecting, with its own message.
    }
  }
  return addresses.some((a) => mailAddressRefused(a, allow)) ? MAIL_HOST_MESSAGE : null;
}

const dnsLookupAll = (host: string) =>
  new Promise<LookupAddress[]>((resolve, reject) => dnsLookup(host, { all: true }, (err, list) => (err ? reject(err) : resolve(list))));

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/**
 * A `lookup` for http(s).request: resolves the name, then refuses it when any address it gives
 * is internal (unless allowed). The connection uses exactly the addresses checked here.
 */
export function guardedLookup(env: Record<string, string | undefined> = process.env) {
  const allow = allowedInternal(env);
  return checkedLookup(allow, (address) => {
    const verdict = addressVerdict(address);
    return verdict && !allow.address(address) ? new BlockedAddressError(verdict) : null;
  });
}

/**
 * SEC-36: the same for a connection to a mail server set in Setup, which may be on the internal
 * network but not this server or where a cloud answers. An address instead of a name is not looked
 * up by a connection, so it has to be checked first (mailLiteralError).
 */
export function mailLookup(env: Record<string, string | undefined> = process.env): LookupFunction {
  const allow = allowedInternal(env);
  return checkedLookup(allow, (address) => (mailAddressRefused(address, allow) ? new Error(MAIL_HOST_MESSAGE) : null)) as LookupFunction;
}

function checkedLookup(allow: ReturnType<typeof allowedInternal>, refusal: (address: string) => Error | null) {
  return (hostname: string, options: { all?: boolean; family?: number } | number, callback: LookupCallback) => {
    const opts = typeof options === "number" ? { family: options } : options;
    dnsLookup(hostname, { all: true, family: opts.family ?? 0 }, (err, addresses) => {
      if (err) return callback(err, opts.all ? [] : "");
      if (!allow.host(hostname)) {
        for (const a of addresses) {
          const refused = refusal(a.address);
          if (refused) return callback(refused, opts.all ? [] : "");
        }
      }
      if (opts.all) callback(null, addresses);
      else callback(null, addresses[0].address, addresses[0].family);
    });
  };
}
