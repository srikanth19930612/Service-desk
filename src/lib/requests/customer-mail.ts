// Phase 439: the mails a customer gets about their request (received, in progress, closed and so on),
// from the rule's own text (Setup > Notification rules) to the blocks of src/lib/mail/customer-layout.ts
// and the plain text beside them. What they may say follows the portal: the status in the requester's
// words, the technician and the priority only where the portal shows them, never a note, a reason or
// any other field. Pure.
import { DateTime } from "luxon";
import { mailLines, type MailBlock, type MailRow } from "@/lib/mail/customer-layout";
import { portalStatus, type StatusWording } from "@/lib/portal-history";
import type { PortalProperty } from "@/lib/portal-request-page";
import { renderTemplate } from "./notification-events";
import { reopenWindowText, replyOutcome, type ReplySettings } from "./reopen";

/** The rules whose mails go to customers: a request's requester and the people kept informed. */
export const isCustomerMail = (event: string) => event === "survey.requester" || /^request\..+\.(requester|cc)$/.test(event);

/** Mails that carry what a technician wrote: a person's mail, not an automatic one. */
const PERSONAL: ReadonlySet<string> = new Set(["request.reply.requester", "request.note.requester"]);
export const isPersonalMail = (event: string) => PERSONAL.has(event);

/** Mails that carry what somebody asks or tells the customer; an approver's question waits for its answer. */
const FROM_A_PERSON: ReadonlySet<string> = new Set([...PERSONAL, "request.approval.need_info.requester"]);

/**
 * Phase 442: whether this mail is held back because the request was raised before the day the mails to
 * customers start from (`raisedFrom`, YYYY-MM-DD in `zone`). Only the automatic ones to customers are:
 * what a person writes to them still goes, and so does every mail to the desk's own people.
 */
export function heldAsOld(event: string, createdAt: Date, raisedFrom: string | null, zone: string): boolean {
  if (!raisedFrom || !isCustomerMail(event) || FROM_A_PERSON.has(event)) return false;
  return DateTime.fromJSDate(createdAt, { zone }).toISODate()! < raisedFrom;
}

type MailRequest = {
  subject: string;
  statusId: string;
  status: StatusWording & { color: string | null };
  priority: { name: string } | null;
  technician: { name: string } | null;
  closedAt: Date | null;
  resolvedAt: Date | null;
  updatedAt: Date;
  editorWaitingSince: Date | null;
  mergedIntoId: string | null;
};

/**
 * The details: the number and the subject (the HTML mail has them in its banner), the status, the rest
 * where the portal shows it, and when it was raised, which every request page there says.
 */
export function detailRows(ref: string, request: MailRequest, properties: readonly PortalProperty[], raisedOn: string | null = null): MailRow[] {
  return [
    { label: "Request", value: ref, inBanner: true },
    { label: "Subject", value: request.subject, inBanner: true },
    { label: "Status", value: portalStatus(request.status), dot: request.status.color ?? undefined },
    ...(request.priority && properties.includes("priority") ? [{ label: "Priority", value: request.priority.name }] : []),
    ...(request.technician && properties.includes("technician") ? [{ label: "Handled by", value: request.technician.name }] : []),
    ...(raisedOn ? [{ label: "Raised on", value: raisedOn }] : []),
  ];
}

/**
 * Phase 441: which stage of the mail (MAIL_STAGES) the request is at. None for one that was cancelled
 * or merged, nor for a finished status of the desk's own, which may mean either.
 */
export function mailStage(request: Pick<MailRequest, "status" | "mergedIntoId">): number | null {
  if (request.mergedIntoId) return null;
  const { systemKey, statusType } = request.status;
  if (systemKey === "open") return 1;
  if (systemKey === "resolved") return 3;
  if (systemKey === "closed") return 4;
  return statusType === "COMPLETED" ? null : 2;
}

/**
 * What a reply to this mail does, in one or two sentences, from the settings as they are (the reopen
 * window, the closing of resolved requests), so a mail never promises what the desk will not do.
 */
export function replyNote(
  request: MailRequest,
  settings: ReplySettings & { createFromEmail: boolean },
  closure: { autoCloseResolvedAfterDays: number },
  /** The request it was merged into, when the customer is part of that one too. */
  mergedRef: string | null = null,
  now = new Date(),
): string {
  if (request.mergedIntoId) return `We have joined it with ${mergedRef ? `your request ${mergedRef}` : "another request"} about the same matter, and the work goes on there. You can still reply to this email.`;
  if (request.status.statusType !== "COMPLETED") return "If you want to add anything, reply to this email.";
  const outcome = replyOutcome(request, settings, { by: "REQUESTER", byEmail: true }, now);
  const mode = settings.reopenMode ?? "WITHIN_DAYS";
  if (outcome.action === "KEEP") return outcome.notify ? "If you want to add anything, reply to this email and our team will read it." : "If you still need help with this, please raise a new request.";
  if (outcome.action === "NEW_REQUEST") {
    return settings.createFromEmail ? "If you need more help with this, reply to this email. Your reply will start a new request linked to this one." : "If you need more help with this, please raise a new request.";
  }
  if (request.status.systemKey === "resolved") {
    const days = closure.autoCloseResolvedAfterDays;
    const closes = days > 0 ? ` If we do not hear from you, the request closes after ${days === 1 ? "1 day" : `${days} days`}.` : "";
    return `If the problem is not fixed, reply to this email and we will reopen the request.${closes}`;
  }
  // A status of its own kind is reopened whenever the reply comes; so is any, in that mode.
  const listed = settings.reopenFromStatusIds.length ? settings.reopenFromStatusIds.includes(request.statusId) : request.status.systemKey !== "canceled";
  if (!listed || mode !== "WITHIN_DAYS") return "If you need more help with this, reply to this email and we will reopen the request.";
  const later = settings.createFromEmail ? "A later reply starts a new request linked to this one." : "After that, please raise a new request.";
  return `If you need more help with this, reply to this email within ${reopenWindowText(settings.reopenWithinHours)} of closing and we will reopen the request. ${later}`;
}

export type CustomerText = {
  heading: string | null;
  blocks: MailBlock[];
  text: string;
  /** The line mail lists show beside the subject. */
  preview: string;
};

const ONLY = /^\s*\{\{\s*([\w.]+)\s*\}\}\s*$/;

/**
 * A rule's text as the mail's blocks and its plain text. A first line starting with "# " is the
 * heading. A placeholder that stands alone may be more than words: the details card, the button (left
 * out for someone who cannot sign in), the resolution set apart, or formatted text.
 */
export function customerText(
  template: string,
  values: Record<string, string | null | undefined>,
  options: {
    rows: MailRow[];
    /** The request on the portal, when the reader can open it. */
    portalUrl: string | null;
    /** Formatted values, cleaned and made ready for mail. */
    html?: Record<string, string | null | undefined>;
    /** The resolution only repeats what the mail says (a merged request's). */
    hideResolution?: boolean;
  },
): CustomerText {
  const lines = template.replace(/\r\n?/g, "\n").trim().split("\n");
  const first = /^#\s+(.+)$/.exec(lines[0] ?? "");
  const heading = first ? renderTemplate(first[1], values).replace(/\s+/g, " ").trim() || null : null;
  const blocks: MailBlock[] = [];
  const text: string[] = heading ? [heading] : [];
  const words = (s: string) => {
    for (const part of s.split(/\n{2,}/)) {
      const t = part.trim();
      if (!t) continue;
      blocks.push({ kind: "text", text: t });
      text.push(t);
    }
  };
  const button = (label: string, url: string) => {
    blocks.push({ kind: "button", label, url });
    text.push(`${label}: ${url}`);
  };
  for (const p of (first ? lines.slice(1) : lines).join("\n").split(/\n{2,}/)) {
    const key = ONLY.exec(p)?.[1];
    if (key === "request.details") {
      blocks.push({ kind: "details", rows: options.rows });
      text.push(options.rows.map((r) => `${r.label}: ${r.value}`).join("\n"));
    } else if (key === "request.button" || key === "request.portalLink") {
      if (options.portalUrl) button("View your request", options.portalUrl);
    } else if (key === "survey.link") {
      if (values[key]) button("Give your feedback", values[key]);
    } else if (key === "request.resolution") {
      const own = values[key]?.trim();
      if (!own || options.hideResolution) continue;
      blocks.push({ kind: "quote", title: "What we did", html: options.html?.[key] || mailLines(own) });
      text.push(`What we did:\n${own}`);
    } else if (key && options.html?.[key]) {
      blocks.push({ kind: "html", html: options.html[key] });
      text.push((values[key] ?? "").trim());
    } else words(renderTemplate(p, values));
  }
  // The greeting says nothing; the line after it does.
  const said = blocks.flatMap((b) => (b.kind === "text" ? [b.text] : []));
  const preview = (said.find((t) => !/^(hello|hi|dear)\b.{0,80},?$/i.test(t)) ?? said[0] ?? heading ?? "").replace(/\s+/g, " ").slice(0, 140);
  return { heading, blocks, text: text.filter(Boolean).join("\n\n"), preview };
}

/** The last line of the mail: true of every one, whatever a reply does. */
export const footnote = (event: string, ref: string, oneThread = false) =>
  `${isPersonalMail(event) ? "" : "This is an automatic message about your request.\n"}${
    oneThread ? `To write to us about ${ref}, reply to this email.` : `When you reply, please keep [${ref}] in the subject.`
  }`;
