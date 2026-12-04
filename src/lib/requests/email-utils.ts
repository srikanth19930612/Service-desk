// Pure helpers for inbound email (no database access).
import type { EmailMessage } from "@/generated/prisma/client";

/** Addresses that belong to machines: nobody reads mail sent to them. */
export const AUTOMATED_ADDRESS = /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/i;

/** Whether an address is on a list of addresses and "@domain" entries (Phase 338). */
export function senderListed(address: string, list: readonly string[]) {
  const a = address.trim().toLowerCase();
  return list.some((entry) => {
    const e = entry.trim().toLowerCase();
    return e.startsWith("@") ? a.endsWith(e) && a.indexOf("@") === a.length - e.length : a === e;
  });
}

/**
 * Why an email must not create or update a request (auto-replies, bounces, loops), or null.
 * Senders on `automatedSenders` (Setup > Mail server settings) pass the automatic-mail checks:
 * their alerts are wanted as requests. Mail from the desk's own addresses never does.
 */
export function loopReason(msg: Pick<EmailMessage, "fromAddress" | "headers">, ownAddresses: string[], automatedSenders: readonly string[] = []): string | null {
  const from = msg.fromAddress.toLowerCase();
  const h = (msg.headers ?? {}) as Record<string, string | undefined>;
  if (ownAddresses.includes(from)) return "Sent from the service desk's own address";
  if (senderListed(from, automatedSenders)) return null;
  if (AUTOMATED_ADDRESS.test(from)) return "Automated sender";
  const autoSubmitted = (h["auto-submitted"] ?? "").toLowerCase();
  if (autoSubmitted && autoSubmitted !== "no") return "Auto-submitted message";
  if (/^(bulk|junk|list|auto_reply)$/i.test((h.precedence ?? "").trim())) return "Bulk or auto-reply precedence";
  if (h["x-autoreply"] || h["x-autorespond"]) return "Auto-reply header";
  return null;
}

/** Removes quoted history below common reply separators. */
const QUOTE_START = (l: string) =>
  /^On .+wrote:\s*$/.test(l.trim()) ||
  /^-{2,}\s*Original Message\s*-{2,}/i.test(l.trim()) ||
  /^-{2,}\s*Forwarded message\s*-{2,}/i.test(l.trim()) ||
  /^Begin forwarded message:/i.test(l.trim()) ||
  /^From: .+/.test(l.trim()) ||
  l.startsWith(">");

/**
 * Splits an email body into what the sender wrote now and the quoted or forwarded part below
 * it. Email commands are only read from the fresh part: quoted text may come from someone else.
 */
export function splitQuoted(text: string) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const cut = lines.findIndex(QUOTE_START);
  return cut < 0 ? { fresh: lines.join("\n"), quoted: "" } : { fresh: lines.slice(0, cut).join("\n"), quoted: lines.slice(cut).join("\n") };
}

export function stripQuotedReply(text: string) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const cut = lines.findIndex(
    (l) => /^On .+wrote:\s*$/.test(l.trim()) || /^-{2,}\s*Original Message\s*-{2,}/i.test(l.trim()) || /^From: .+/.test(l.trim()) || l.startsWith(">"),
  );
  return (cut > 0 ? lines.slice(0, cut) : lines).join("\n").trim();
}

/**
 * Mail sent through a mailing list (List-Id). It may still become a request (a support address
 * can be a group mailbox), but automatic answers are never sent to it.
 */
export const viaMailingList = (msg: Pick<EmailMessage, "headers">) => Boolean(((msg.headers ?? {}) as Record<string, unknown>)["list-id"]);
