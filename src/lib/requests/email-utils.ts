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

type Received = Pick<EmailMessage, "fromAddress" | "headers"> & Partial<Pick<EmailMessage, "subject" | "inReplyTo" | "references">>;

const headersOf = (msg: Pick<EmailMessage, "headers">) => (msg.headers ?? {}) as Record<string, string | undefined>;

/** Subjects a mail program writes for its owner: always followed by the subject answered. */
const AUTOMATIC_SUBJECT = /^\s*(automatic reply|auto(matic)?[ -]?(reply|response))\s*:/i;
/** The same, and the wordings of absences and bounces that a person could also write about: only on an answer to our mail. */
const AUTOMATIC_ANSWER = /^\s*(automatic reply|auto(matic)?[ -]?(reply|response)|out of (the )?office|undeliverable|undelivered mail|delivery (status notification|failure|has failed)|mail delivery (failed|failure)|returned mail|failure notice)\b/i;

/** Whether an email answers another: it names one, or its subject carries a request's tag. */
const isAnswer = (msg: Received) => Boolean(msg.inReplyTo || msg.references) || /\[\S*\d+\]/.test(msg.subject ?? "");

/** A bounce has no sender to return to: Return-Path is there and empty (kept as text or, by the parser, as JSON). */
function emptyReturnPath(value: string | undefined): boolean {
  if (value === undefined) return false;
  return !/[^\s<>"']+@[^\s<>"']+/.test(value);
}

/**
 * Why an email must not create or update a request (auto-replies, bounces, loops), or null.
 * Senders on `automatedSenders` (Setup > Mail server settings) pass the automatic-mail checks:
 * their alerts are wanted as requests. Mail from the desk's own addresses never does.
 */
export function loopReason(msg: Received, ownAddresses: string[], automatedSenders: readonly string[] = []): string | null {
  const from = msg.fromAddress.toLowerCase();
  const h = headersOf(msg);
  if (ownAddresses.includes(from)) return "Sent from the service desk's own address";
  if (senderListed(from, automatedSenders)) return null;
  if (AUTOMATED_ADDRESS.test(from)) return "Automated sender";
  const autoSubmitted = (h["auto-submitted"] ?? "").toLowerCase();
  if (autoSubmitted && autoSubmitted !== "no") return "Auto-submitted message";
  if (/^(bulk|junk|list|auto_reply)$/i.test((h.precedence ?? "").trim())) return "Bulk or auto-reply precedence";
  if (h["x-autoreply"] || h["x-autorespond"]) return "Auto-reply header";
  // Phase 439: bounces, delivery and read reports, and absence notes that name themselves only here.
  if (/multipart\/report/i.test(h["content-type"] ?? "")) return "Delivery or read report";
  if (emptyReturnPath(h["return-path"])) return "Bounce or automatic answer (no return address)";
  const subject = msg.subject ?? "";
  if (AUTOMATIC_SUBJECT.test(subject) || (isAnswer(msg) && AUTOMATIC_ANSWER.test(subject))) return "Automatic answer";
  return null;
}

/**
 * Phase 439: an answer that asks for no automatic answers was written by a program, though perhaps
 * with a person's words in it (another company's desk answers so). Its words are kept on the
 * request, but it never reopens one, never raises one and is never answered.
 */
export const programAnswer = (msg: Pick<EmailMessage, "headers">) => {
  const value = (headersOf(msg)["x-auto-response-suppress"] ?? "").trim();
  return value !== "" && !/^none$/i.test(value);
};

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
