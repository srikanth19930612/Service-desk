// Phase 449: reading the reports mail servers send back when a mail did not arrive. Pure.

/** Why a mail did not reach an address. */
export type BounceKind = "ADDRESS" | "REFUSED" | "FULL" | "SIZE" | "OTHER";
/** One address a mail did not reach (EmailMessage.bounces). */
export type MailBounce = { address: string; kind: BounceKind; code: string | null; detail: string | null; at: string };
/** What a returned mail says: the addresses, and the Message-IDs of the mail it is about. */
export type BounceReport = { failures: Omit<MailBounce, "at">[]; ids: string[] };

export const BOUNCE_TEXT: Record<BounceKind, string> = {
  ADDRESS: "The email address is wrong or no longer exists.",
  REFUSED: "The other company's mail server refused it. The address may be right.",
  FULL: "The mailbox is full. The address is right.",
  SIZE: "The email was too large.",
  OTHER: "It could not be delivered.",
};

const NOBODY = /(user|recipient|mailbox|address|account)[^.\n]{0,40}(unknown|not found|does ?n[o']t exist|not exist|invalid|unavailable|disabled|no longer)|(unknown|no such|invalid|nonexistent) (user|recipient|mailbox|address|account)|recipientnotfound|domain[^.\n]{0,30}(not found|does ?n[o']t exist)/i;

/** What a status code (RFC 3463) and the server's words mean. */
export function bounceKind(code: string | null, words = ""): BounceKind {
  // 5.4.1 is Microsoft 365's "Recipient address rejected" for people it does not know.
  if (code && /^5\.(1\.(1|2|3|6|10)|2\.1|4\.(1|4|310))$/.test(code)) return "ADDRESS";
  if (code && /^5\.7\./.test(code)) return "REFUSED";
  if (code && /^[45]\.2\.2$/.test(code)) return "FULL";
  if (code && /^5\.(2\.3|3\.4)$/.test(code)) return "SIZE";
  if (NOBODY.test(words)) return "ADDRESS";
  if (/quota|mailbox (is )?full/i.test(words)) return "FULL";
  if (/too large|size limit/i.test(words)) return "SIZE";
  if (/spam|blocked|policy|denied|reputation/i.test(words)) return "REFUSED";
  return "OTHER";
}

const address = (line: string | undefined) => line?.replace(/^[^;]*;/, "").replace(/[<>]/g, "").trim().toLowerCase() || null;
const words = (s: string | undefined) => s?.replace(/\s+/g, " ").trim().slice(0, 500) || null;

/**
 * Reads a delivery report from the received mail's text (the parser puts the report's lines there) and
 * its source. Null when it is not one, or names nobody for good: a delay is not a failure.
 */
export function readBounce(contentType: string, text: string, source: string, threadIds: string): BounceReport | null {
  if (!/multipart\/report/i.test(contentType) || !/delivery-status/i.test(contentType)) return null;
  const failures: BounceReport["failures"] = [];
  // Each person's lines stand together; a long one goes on, indented, on the next line.
  for (const block of text.replace(/\r\n?/g, "\n").replace(/\n[ \t]+/g, " ").split(/\n\s*\n/)) {
    const field = (name: string) => new RegExp(`^${name}:[ \\t]*(.+)$`, "im").exec(block)?.[1];
    const to = address(field("Original-Recipient")) ?? address(field("Final-Recipient"));
    const final = address(field("Final-Recipient"));
    const action = field("Action")?.trim().toLowerCase();
    const code = /\b([245]\.\d{1,3}\.\d{1,3})\b/.exec(field("Status") ?? "")?.[1] ?? null;
    if (!final || !to || (action && action !== "failed") || (code && !code.startsWith("5") && !(action === "failed"))) continue;
    const detail = words(field("Diagnostic-Code"));
    for (const a of new Set([to, final])) if (a.includes("@") && !failures.some((f) => f.address === a)) failures.push({ address: a, kind: bounceKind(code, detail ?? ""), code, detail });
  }
  if (!failures.length) return null;
  const ids = new Set(threadIds.match(/<[^<>\s]+>/g) ?? []);
  for (const m of source.matchAll(/^(?:message-id|in-reply-to):\s*(<[^<>\s]+>)/gim)) ids.add(m[1]);
  return { failures, ids: [...ids].slice(0, 60) };
}

/** The bounces kept on a mail. */
export const bouncesOf = (json: unknown): MailBounce[] => (Array.isArray(json) ? (json as MailBounce[]).filter((b) => b && typeof b.address === "string") : []);

/** The refusals nodemailer reports for a mail the server took for some people only, or for nobody. */
export function sendRefusals(info: unknown): Omit<MailBounce, "at">[] {
  const errors = (info as { rejectedErrors?: { recipient?: string; response?: string; responseCode?: number }[] } | null)?.rejectedErrors ?? [];
  return errors.flatMap((e) => {
    if (!e.recipient || !(Number(e.responseCode) >= 500)) return [];
    const code = /\b(5\.\d{1,3}\.\d{1,3})\b/.exec(e.response ?? "")?.[1] ?? null;
    return [{ address: e.recipient.toLowerCase(), kind: bounceKind(code, e.response ?? ""), code, detail: words(e.response) }];
  });
}
