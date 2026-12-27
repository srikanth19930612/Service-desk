import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { noticesForEmail } from "@/lib/notifications";
import { MAX_MAIL_ATTACHMENT_BYTES, type MailFile } from "@/lib/storage";
import { FILES_NOTE_PLACE, filesLeftOut, withFilesNote, withoutPictures } from "@/lib/rich-text/mail-html";
import { nameSpan } from "@/lib/instance";
import { AUTOMATED_ADDRESS, senderListed } from "@/lib/requests/email-utils";
import { getSetting } from "@/lib/settings";
import { requestThread } from "./thread";

type Tx = Prisma.TransactionClient | typeof db;

export type OutgoingEmail = {
  to: string[];
  cc?: string[];
  /** Blind copies: sent, never listed with the mail in the app. */
  bcc?: string[];
  /** Files already in storage; those over the mail limit are named in the text instead. Phase 420: one with `cid` is a picture the HTML shows in place. */
  attachments?: MailFile[];
  subject: string;
  text: string;
  html?: string;
  entityType?: string;
  entityId?: string;
  inReplyTo?: string;
  references?: string;
  sendAfter?: Date;
  /** Message-ID to use; generated when omitted so replies can be threaded even before sending. */
  messageId?: string;
  /** An automatic answer (a receipt, a rejection), or "generated": an automatic notice. Sent with Auto-Submitted so other systems do not answer it. */
  autoReply?: boolean | "generated";
  /** Phase 448: about a request, but a mail of its own (one forwarded to outsiders): it keeps its subject. */
  ownThread?: boolean;
  /** Phase 239: the notification rule sending it (Setup > Notification templates); none for mail sent by hand. */
  notificationEvent?: string;
};

/** Base URL of this app for links in emails. */
export function appUrl() {
  return process.env.APP_URL ?? "http://localhost:3000";
}

export function defaultFrom() {
  return process.env.SMTP_FROM || "Service Desk <servicedesk@localhost>";
}

/** The address part of a "Name <address>" header (or the header itself). */
export function addressOf(header: string) {
  return (header.match(/<([^>]+)>/)?.[1] ?? header).trim().toLowerCase();
}

/** The From and Reply-To of one outgoing mail: the reply-back name on the configured address. */
export function senderHeaders(fromAddress: string, mail: { replyBackName: string; replyTo: string | null }) {
  return {
    from: mail.replyBackName ? { name: mail.replyBackName, address: addressOf(fromAddress) } : fromAddress,
    ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
  };
}

/** Domain used in generated Message-IDs. */
export function mailDomain() {
  const from = defaultFrom().match(/@([^>\s]+)/)?.[1];
  // Phase 448: with the server set up in Setup, SMTP_FROM may still be the example's.
  if (from && !/^(example\.(com|org|net)|localhost)$/i.test(from)) return from;
  try {
    return new URL(process.env.APP_URL ?? "http://localhost").hostname;
  } catch {
    return "localhost";
  }
}

export function newMessageId(tag = "msg") {
  return `<${tag}.${randomBytes(10).toString("hex")}@${mailDomain()}>`;
}

/** Stable thread root for a request; replies that reference it are matched back to the request. */
export function requestThreadId(requestId: string) {
  return `<request.${requestId}@${mailDomain()}>`;
}

/** Finds a request id in In-Reply-To / References headers. */
export function requestIdFromReferences(...headers: (string | null | undefined)[]) {
  for (const h of headers) {
    const m = h?.match(/<request\.([a-z0-9]+)@/i);
    if (m) return m[1];
  }
  return null;
}

/**
 * Queues an email in the outbox. The worker delivers it (with retries), so callers never
 * block on SMTP and the email commits atomically with the change that caused it.
 */
export async function enqueueEmail(email: OutgoingEmail, tx: Tx = db) {
  // Addresses under the reserved name "invalid" (RFC 2606) can never be delivered: anonymized
  // people's (Phase 252) and unknown senders'. They are left out rather than failing and retrying.
  // Phase 338: so are machines' addresses (noreply@, postmaster@...) and the automatic senders
  // listed in Setup: nobody reads them, and mail to them only comes back as a bounce.
  const { automatedSenders } = await getSetting("mail", tx);
  const deliverable = (a: string) => !/[.@]invalid$/.test(a) && !AUTOMATED_ADDRESS.test(a) && !senderListed(a, automatedSenders);
  const named = [...new Set(email.to.map((a) => a.trim().toLowerCase()).filter(Boolean))].filter(deliverable);
  const copied = (email.cc ?? []).filter((a) => deliverable(a.trim().toLowerCase()));
  // Phase 253: when every To address was left out, those copied still get the mail, as its To.
  const to = named.length ? named : [...new Set(copied.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  const cc = named.length ? copied : [];
  if (to.length === 0) return null;
  // Files go along while they fit the mail limit; the rest are named so nobody misses them.
  const attachments: MailFile[] = [];
  const left: string[] = [];
  // Phase 420: pictures the HTML shows in place that are left out; the HTML then says so in words.
  const leftPictures: string[] = [];
  let bytes = 0;
  for (const f of email.attachments ?? []) {
    if (bytes + f.size <= MAX_MAIL_ATTACHMENT_BYTES) {
      attachments.push(f);
      bytes += f.size;
    } else {
      left.push(f.fileName);
      if (f.cid) leftPictures.push(f.cid);
    }
  }
  const note = left.length ? `\n\n${filesLeftOut(left)}` : "";
  // The same news in the app's bell, committed with the email.
  await noticesForEmail(tx, { to, subject: email.subject, text: email.text, entityType: email.entityType, entityId: email.entityId }, appUrl());
  const thread = email.entityType === "Request" && email.entityId && !email.ownThread ? await requestThread(tx, email.entityId, to, requestThreadId(email.entityId)) : null;
  return tx.emailMessage.create({
    data: {
      direction: "OUTBOUND",
      status: "QUEUED",
      fromAddress: defaultFrom(),
      toAddresses: to,
      ccAddresses: cc,
      bccAddresses: [...new Set((email.bcc ?? []).map((a) => a.trim().toLowerCase()).filter(Boolean))].filter(deliverable),
      attachments: attachments as unknown as Prisma.InputJsonValue,
      subject: email.subject.slice(0, 500),
      sentSubject: thread?.subject ?? null,
      textBody: email.text + note,
      htmlBody: email.html ? withFilesNote(withoutPictures(email.html, leftPictures), left) : null,
      entityType: email.entityType ?? null,
      entityId: email.entityId ?? null,
      messageId: email.messageId ?? newMessageId(),
      inReplyTo: thread?.inReplyTo ?? email.inReplyTo ?? null,
      references: thread?.references ?? email.references ?? null,
      sendAfter: email.sendAfter ?? new Date(),
      notificationEvent: email.notificationEvent ?? null,
      ...(email.autoReply ? { headers: { "auto-submitted": email.autoReply === "generated" ? "auto-generated" : "auto-replied" } } : {}),
    },
  });
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Phase 504: phones show the mail at their own width, and a dark mail program gets dark paper, as the customers' mails do. */
const STAFF_STYLES = (() => {
  const dark = (p: string) =>
    `${p}.page{background-color:#10131a!important;color:#e8ebf1!important}${p}.card{background-color:#1a1f29!important;border-color:#323a4b!important}${p}.ink,${p}.ink p,${p}.ink li,${p}.ink td,${p}.ink th{color:#e8ebf1!important}${p}.ink th{background-color:#2c3342!important}${p}.ink a{color:#a5b4fc!important}${p}.ink a.btn{color:#ffffff!important}${p}.soft{color:#a7b0c0!important}`;
  return `body{margin:0;-webkit-text-size-adjust:100%}.ink{word-break:break-word}.ink img{max-width:100%;height:auto}@media only screen and (max-width:480px){.page{padding:0!important}.card{border:0!important;border-radius:0!important;padding:20px 18px!important}}@media (prefers-color-scheme:dark){${dark("")}}${dark("[data-ogsc] ")}`;
})();

/**
 * Wraps paragraphs in a minimal, email-client-safe HTML layout. A paragraph is plain text
 * (escaped here, its line breaks kept) or `{ html }`: formatted text that was sanitized when it was saved (Phase 169).
 */
export function renderEmailHtml(title: string, paragraphs: (string | { html: string })[], action?: { label: string; url: string }) {
  const body = paragraphs.map((p) => (typeof p === "string" ? `<p style="margin:0 0 12px">${escapeHtml(p).replace(/\r?\n/g, "<br>")}</p>` : `<div style="margin:0 0 12px">${p.html}</div>`)).join("");
  const button = action
    ? `<p style="margin:20px 0"><a href="${escapeHtml(action.url)}" style="background:#4f46e5;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">${escapeHtml(action.label)}</a></p>`
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(title)}</title><style>${STAFF_STYLES}</style></head><body class="page" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#0f172a;background-color:#f8fafc;padding:24px">
<div class="card" style="max-width:560px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:24px">
<div class="ink"><h2 style="margin:0 0 16px;font-size:18px">${escapeHtml(title)}</h2>${body}${FILES_NOTE_PLACE}</div>${button}
<p class="soft" style="margin:24px 0 0;color:#64748b;font-size:12px">${nameSpan()}</p></div></body></html>`;
}
