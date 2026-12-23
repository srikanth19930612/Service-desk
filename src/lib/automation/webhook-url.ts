// The webhook URL check, apart from ./actions.ts: that module is also used in the browser (the
// action editor), and this one needs the server's network modules (Phase 161).
import { allowedInternal, hostError } from "@/lib/net/address-guard";

/**
 * Hosts a webhook may never call: this server's own addresses and the internal network
 * (private, link-local, unique-local and IPv4-mapped forms of them), unless the server
 * configuration allows them (WEBHOOK_ALLOWED_HOSTS). Names are checked again by the address they
 * resolve to when the call is made (src/lib/net/address-guard.ts).
 *
 * Phase 415: https only. Over plain http, whatever a call carries (a request's text, a header with
 * a key) can be read on the way. The one exception is a host the server configuration allows
 * (WEBHOOK_ALLOWED_HOSTS): a system on the internal network that speaks no https.
 */
export const PLAIN_HTTP_MESSAGE = "Use an https:// address: over plain http, what is sent can be read on the way. The server configuration can allow an internal host (WEBHOOK_ALLOWED_HOSTS).";

export function webhookUrlError(url: string, env: Record<string, string | undefined> = process.env): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "Enter a full http(s) URL.";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "Only http and https URLs can be called.";
  if (u.username || u.password) return "Put credentials in a header, not in the URL.";
  const bad = hostError(u.hostname, env);
  if (bad) return bad;
  if (u.protocol === "http:") {
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const allow = allowedInternal(env);
    if (!allow.host(host) && !allow.address(host)) return PLAIN_HTTP_MESSAGE;
  }
  return null;
}
