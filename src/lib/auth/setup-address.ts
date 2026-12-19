// SEC-37: Setup only from the office. SETUP_ALLOWED_ADDRESSES in the server's configuration lists the
// addresses and ranges Setup rights count from; empty, they count from anywhere. The server's owner
// decides, not an administrator. Checked where a signed-in person's rights are worked out
// (getCurrentUser), not by the page's address: a server action can be posted to any address.
import { BlockList, isIP } from "node:net";
import type { CurrentUser } from "./user-context";

type Env = Record<string, string | undefined>;

const entries = (env: Env) =>
  (env.SETUP_ALLOWED_ADDRESSES ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);

/** Adds one address or range ("203.0.113.7", "198.51.100.0/24", "2001:db8::/48"); false when it is neither. */
function add(list: BlockList, entry: string): boolean {
  const [address, bits, ...more] = entry.split("/");
  const family = isIP(address);
  if (!family || more.length || address.includes("%")) return false;
  const type = family === 4 ? "ipv4" : "ipv6";
  if (bits === undefined) {
    list.addAddress(address, type);
    return true;
  }
  // "/0" would allow everyone while looking like a limit: leave the setting empty for that.
  if (!/^\d{1,3}$/.test(bits) || Number(bits) < 1 || Number(bits) > (family === 4 ? 32 : 128)) return false;
  list.addSubnet(address, Number(bits), type);
  return true;
}

/** The entries that are not an address or a range; the app does not start with any. */
export const badSetupAddresses = (env: Env = process.env) => entries(env).filter((e) => !add(new BlockList(), e));

/** Whether Setup is limited to some addresses. */
export const setupLimited = (env: Env = process.env) => entries(env).length > 0;

/** Whether Setup rights count from this address. With a list set, an unknown address is refused. */
export function setupAllowedFrom(ip: string | null, env: Env = process.env): boolean {
  const all = entries(env);
  if (!all.length) return true;
  const plain = (ip ?? "").replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const family = isIP(plain);
  if (!family) return false;
  const list = new BlockList();
  for (const e of all) add(list, e);
  // An IPv4 address written as IPv6 (::ffff:203.0.113.7) matches the IPv4 entries too.
  return list.check(plain, family === 4 ? "ipv4" : "ipv6");
}

/** The same person without their Setup rights; `setupAway` says so, for the page that refuses them. */
export function withoutSetup(user: CurrentUser): CurrentUser {
  const grants = user.grants.filter((g) => !g.module.startsWith("admin."));
  return grants.length === user.grants.length ? user : { ...user, grants, setupAway: true };
}
