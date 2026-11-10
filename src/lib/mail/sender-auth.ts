// Whether a received mail really comes from the address in its From line (SEC-02,
// docs/security/2026-11-08-review.md). The desk does not check SPF, DKIM or DMARC itself: the
// receiving mail server (Microsoft 365, Exchange, Gmail and most hosted mail) records its results
// in an Authentication-Results header at the top of the message, and this reads that. Pure.

export type SenderAuth = "pass" | "fail" | "none";
export const SENDER_CHECKS = ["failed", "unverified", "off"] as const;
export type SenderCheck = (typeof SENDER_CHECKS)[number];

export const SENDER_CHECK_LABELS: Record<SenderCheck, string> = {
  failed: "Refuse mail that failed the sender checks (recommended)",
  unverified: "Accept only mail that passed the sender checks",
  off: "Off: trust the From address",
};

/** The value of each Authentication-Results header, top first, from the raw header lines. */
export function authResultsHeaders(lines: readonly { key: string; line: string }[]): string[] {
  return lines.filter((l) => l.key.toLowerCase() === "authentication-results").map((l) => l.line.replace(/^[^:]*:\s*/, "").replace(/\r?\n[ \t]+/g, " ").trim());
}

/** The server that wrote a header (its authserv-id), or null when it names none (Microsoft 365). */
function authservId(value: string): string | null {
  const first = value.split(";")[0].trim();
  return first && !first.includes("=") ? first.split(/\s+/)[0].toLowerCase() : null;
}

function results(value: string) {
  const out: Record<string, string> = {};
  for (const m of value.matchAll(/(?:^|;|\s)(dmarc|dkim|spf|compauth)\s*=\s*([a-z]+)/gi)) {
    const method = m[1].toLowerCase();
    // The first result of a method counts (several DKIM signatures: any pass is enough).
    if (method === "dkim" && out.dkim === "pass") continue;
    out[method] = method === "dkim" && m[2].toLowerCase() === "pass" ? "pass" : (out[method] ?? m[2].toLowerCase());
  }
  return out;
}

/**
 * The verdict of the receiving server: the top Authentication-Results header, or with
 * `trustedServer` the top one that server wrote (a sender can add headers of its own below it).
 * DMARC decides when present; otherwise a DKIM or SPF pass passes and a failure of both fails.
 */
export function senderAuthOf(headers: string[], trustedServer = ""): SenderAuth {
  const trusted = trustedServer.trim().toLowerCase();
  const chosen = trusted ? headers.find((h) => authservId(h) === trusted) : headers[0];
  if (!chosen) return "none";
  const r = results(chosen);
  // Microsoft 365's composite verdict is its last word: it can pass forwarded mail that DMARC
  // fails (ARC, trusted forwarders), so when it is there it decides.
  if (r.compauth === "pass" || r.compauth === "softpass") return "pass";
  if (r.compauth === "fail") return "fail";
  if (r.dmarc === "pass" || r.dmarc === "bestguesspass") return "pass";
  if (r.dmarc === "fail") return "fail";
  if (r.dkim === "pass" || r.spf === "pass") return "pass";
  // Neither passed: a hard failure of either fails; softfail, neutral or none prove nothing.
  if (r.spf === "fail" || r.dkim === "fail") return "fail";
  return "none";
}

/** Why a mail is refused under the desk's sender check, or null when it is accepted. */
export function senderRefusal(auth: SenderAuth, check: SenderCheck): string | null {
  if (check === "off") return null;
  if (auth === "fail") return "The receiving mail server found the sender address forged (DMARC, DKIM or SPF failed).";
  if (check === "unverified" && auth !== "pass") return "The sender address could not be verified (no DMARC, DKIM or SPF pass from the mail server).";
  return null;
}
