// The webhook URL check, apart from ./actions.ts: that module is also used in the browser (the
// action editor), and this one needs the server's network modules (Phase 161).
import { hostError } from "@/lib/net/address-guard";

/**
 * Hosts a webhook may never call: this server's own addresses and the internal network
 * (private, link-local, unique-local and IPv4-mapped forms of them), unless the server
 * configuration allows them (WEBHOOK_ALLOWED_HOSTS). Names are checked again by the address they
 * resolve to when the call is made (src/lib/net/address-guard.ts).
 */
export function webhookUrlError(url: string, env: Record<string, string | undefined> = process.env): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "Enter a full http(s) URL.";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "Only http and https URLs can be called.";
  if (u.username || u.password) return "Put credentials in a header, not in the URL.";
  return hostError(u.hostname, env);
}
