// Renders notification templates and queues the emails in the outbox.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { renderEmailHtml, requestThreadId } from "@/lib/mail/outbox";
import { enqueueEmailFor, type MailPerson } from "@/lib/mail/personal";
import { appTimeZone, formatDateTimeFor } from "@/lib/time";
import { renderCustomerMail } from "@/lib/mail/customer-layout";
import { mailColours } from "@/lib/mail/mail-colours";
import { logoUrl } from "@/lib/instance-name";
import { portalStatus } from "@/lib/portal-history";
import { portalRequestPageOf } from "@/lib/portal-request-page";
import { customerText, detailRows, footnote, heldAsOld, isCustomerMail, isPersonalMail, mailStage, replyNote } from "./customer-mail";
import { NOTIFICATION_EVENTS, pickedFor, renderTemplate, ruleText } from "./notification-events";
import { formatRef } from "./ref";
import { rcaMissing } from "./rca";
import { evaluateCriteria, type CriteriaSubject } from "./criteria";
import { getSetting } from "@/lib/settings";
import type { MailFile } from "@/lib/storage";
import { carriedPictures, mailReadyHtml, withNote } from "@/lib/rich-text/mail-html";
import { sanitizeRichHtml } from "@/lib/rich-text/sanitize";
import { approvalButtonsHtml, approvalButtonsText, approvalDecisionUrl, BUTTONS_PLACEHOLDER } from "./approval-links";

type Tx = Prisma.TransactionClient | typeof db;

export const NOTIFY_INCLUDE = {
  requester: { select: { id: true, name: true, email: true, isActive: true, loginEnabled: true } },
  technician: { select: { id: true, name: true, email: true, isActive: true } },
  group: { select: { id: true, name: true, email: true } },
  status: { select: { name: true, systemKey: true, statusType: true, stopTimer: true, color: true } },
  priority: { select: { name: true } },
  site: { select: { timeZone: true } },
  // Phase 439: for the mails to the customer (see ./customer-mail).
  mergedInto: { select: { number: true, kind: true, requesterId: true } },
  followUpOf: { select: { number: true, kind: true } },
} satisfies Prisma.RequestInclude;

export type NotifiableRequest = Prisma.RequestGetPayload<{ include: typeof NOTIFY_INCLUDE }>;

const appUrl = () => process.env.APP_URL ?? "http://localhost:3000";

export function placeholderValues(
  request: NotifiableRequest,
  prefixes: { incidentPrefix: string; servicePrefix: string },
  extra: Record<string, string | null | undefined> = {},
  /** The reader's own date format and zone (My account); the site's zone and the organisation's format without. */
  person: MailPerson | null = null,
) {
  const ref = formatRef(request, prefixes);
  const zone = person?.timeZone ?? request.site?.timeZone ?? undefined;
  return {
    "request.ref": ref,
    "request.subject": request.subject,
    "request.description": request.description ?? "",
    "request.status": request.status.name,
    "request.priority": request.priority?.name ?? "Not set",
    "request.dueBy": request.resolutionDueAt ? formatDateTimeFor(person, request.resolutionDueAt, zone) : "Not set",
    "request.earlierRef": request.followUpOf ? formatRef(request.followUpOf, prefixes) : "",
    "request.link": `${appUrl()}/requests/${request.number}`,
    "request.portalLink": `${appUrl()}/portal/requests/${request.number}`,
    "approvals.link": `${appUrl()}/approvals`,
    // Phase 343: the approval mail's Approve and Reject buttons (links in the plain-text mail).
    "approval.approveLink": approvalDecisionUrl(request.number, "approve"),
    "approval.rejectLink": approvalDecisionUrl(request.number, "reject"),
    [BUTTONS_PLACEHOLDER]: approvalButtonsText(request.number),
    "request.resolution": request.resolution ?? "",
    "requester.name": request.requester.name,
    "technician.name": request.technician?.name ?? "Unassigned",
    "group.name": request.group?.name ?? "No group",
    ...extra,
  };
}

/**
 * Sends one notification event about a request to the given addresses.
 * Disabled templates and empty recipient lists are skipped silently. Returns the addresses
 * mailed (none when skipped), so a caller can spare them a second mail about the same thing.
 */
export async function notifyRequest(
  tx: Tx,
  event: string,
  request: NotifiableRequest,
  to: (string | null | undefined)[],
  prefixes: { incidentPrefix: string; servicePrefix: string },
  extra: Record<string, string | null | undefined> = {},
  options: {
    cc?: string[];
    overrideSubject?: string;
    overrideBody?: string;
    autoReply?: boolean;
    /** Files the mail carries. Phase 420: one with a `cid` is a picture the formatted text shows in place. */
    attachments?: MailFile[];
    /** Formatted values (Phase 169) for placeholders in `extra`, such as comment.body: sanitized HTML. */
    htmlValues?: Record<string, string | null | undefined>;
    /** Phase 504: words of the desk at the end of the mail, whatever its template says. */
    lastLine?: string;
  } = {},
): Promise<string[]> {
  const recipients = [...new Set(to.filter((x): x is string => Boolean(x)).map((x) => x.toLowerCase()))];
  if (recipients.length === 0) return [];
  // Junk notification filter (Setup > Notification templates): matching requests send nothing.
  if (await isJunk(tx, request)) return [];
  if (await isHeldAsOld(tx, event, request)) return [];

  let subjectTpl = options.overrideSubject;
  let bodyTpl = options.overrideBody;
  if (!subjectTpl || !bodyTpl) {
    const row = await tx.notificationTemplate.findUnique({ where: { event } });
    const def = NOTIFICATION_EVENTS.find((e) => e.event === event) ?? null;
    const template = row ?? def;
    if (!template || (row && !row.enabled) || (!row && def?.defaultEnabled === false)) return [];
    const text = def ? ruleText(def, row) : template;
    subjectTpl ??= text.subject;
    bodyTpl ??= text.body;
  }
  // A text saved from a form has the browser's line ends.
  bodyTpl = bodyTpl.replace(/\r\n?/g, "\n");

  const thread = requestThreadId(request.id);
  const htmlValues = { "request.description": request.descriptionHtml, "request.resolution": request.resolutionHtml, ...options.htmlValues };
  const carried = carriedPictures(options.attachments);
  if (isCustomerMail(event)) {
    const render = await customerRenderer(tx, event, request, subjectTpl, bodyTpl, prefixes, extra, htmlValues, carried);
    // Only the requester can open the request on the portal, and only with a sign-in: they get the
    // button, and anyone else a mail of their own without it. The copies go with the first mail.
    const own = request.requester.email.toLowerCase();
    const opens = recipients.filter((r) => r === own && request.requester.loginEnabled && request.requester.isActive);
    const groups = [opens, recipients.filter((r) => !opens.includes(r))].filter((g) => g.length);
    for (const [i, group] of groups.entries()) {
      await enqueueEmailFor(
        {
          to: group,
          cc: i ? undefined : options.cc,
          attachments: options.attachments,
          entityType: "Request",
          entityId: request.id,
          inReplyTo: thread,
          references: thread,
          // An automatic mail says so, so that absence notes and other desks do not answer it.
          autoReply: options.autoReply ?? (isPersonalMail(event) ? false : "generated"),
          notificationEvent: event,
        },
        // A button that the people on copy could not use is left out for all of them.
        (person) => withLastLine(render(person, group === opens && !options.cc?.length), options.lastLine),
        tx,
      );
    }
    return recipients;
  }
  // One mail per date format and zone among the readers (My account), each rendered for them.
  await enqueueEmailFor(
    {
      to: recipients,
      cc: options.cc,
      attachments: options.attachments,
      entityType: "Request",
      entityId: request.id,
      inReplyTo: thread,
      references: thread,
      autoReply: options.autoReply,
      // Phase 239: which rule sent it, for the request conversation's Auto notifications.
      notificationEvent: event,
    },
    (person) => {
      const values = placeholderValues(request, prefixes, extra, person);
      const subject = renderTemplate(subjectTpl, values).replace(/\s+/g, " ").trim();
      const text = renderTemplate(bodyTpl, values);
      return withLastLine({ subject, text, html: renderEmailHtml(subject, htmlParagraphs(bodyTpl, values, htmlValues, request.number, carried)) }, options.lastLine);
    },
    tx,
  );
  return recipients;
}

/** A rendered mail with `line` at the end of its words, in both of its parts. */
const withLastLine = <M extends { text: string; html: string }>(mail: M, line = ""): M => (line ? { ...mail, text: `${mail.text.trimEnd()}\n\n${line}`, html: withNote(mail.html, line) } : mail);

/** Phase 439: how a mail to the customer reads and looks, for a reader who can open the portal or not. */
async function customerRenderer(
  tx: Tx,
  event: string,
  request: NotifiableRequest,
  subjectTpl: string,
  bodyTpl: string,
  prefixes: { incidentPrefix: string; servicePrefix: string },
  extra: Record<string, string | null | undefined>,
  htmlValues: Record<string, string | null | undefined>,
  carried: string[],
) {
  // Sequential: a transaction runs on one connection.
  const settings = await getSetting("requests", tx);
  const closureSetting = await getSetting("closure", tx);
  // Phase 450: no closing "after 3 days" is promised while the RCA report is still to come.
  const closure = request.status.systemKey === "resolved" && (await rcaMissing(tx, request)) ? { ...closureSetting, autoCloseResolvedAfterDays: 0 } : closureSetting;
  const instance = await getSetting("instance", tx);
  const { accent } = await getSetting("appearance", tx);
  const colours = mailColours(await getSetting("mailLook", tx), accent);
  const properties = portalRequestPageOf((await getSetting("portalRequestPage", tx)).layout).properties;
  const ref = formatRef(request, prefixes);
  const html = Object.fromEntries(Object.entries(htmlValues).map(([k, v]) => [k, v ? mailReadyHtml(sanitizeRichHtml(v, { pictures: true }), carried) : ""]));
  // The number of the request it was merged into is only for someone whose request that is too.
  const mergedRef = request.mergedInto?.requesterId === request.requesterId ? formatRef(request.mergedInto, prefixes) : null;
  // Outlook shows no WebP; the name stands there in words either way.
  const logo = instance.logo && instance.logo.mimeType !== "image/webp" ? `${appUrl()}${logoUrl(instance.logo)}` : null;
  return (person: MailPerson | null, canOpen: boolean) => {
    const values: Record<string, string | null | undefined> = {
      ...placeholderValues(request, prefixes, {}, person),
      "request.status": portalStatus(request.status),
      "technician.name": request.technician && properties.includes("technician") ? request.technician.name : "our team",
      "request.replyNote": replyNote(request, settings, closure, mergedRef),
      "desk.name": instance.name,
      ...extra,
    };
    const subject = renderTemplate(subjectTpl, values).replace(/\s+/g, " ").trim();
    const mail = customerText(bodyTpl, values, {
      rows: detailRows(ref, request, properties, formatDateTimeFor(person, request.createdAt, person?.timeZone ?? request.site?.timeZone ?? undefined)),
      portalUrl: canOpen ? `${appUrl()}/portal/requests/${request.number}` : null,
      html,
      hideResolution: Boolean(request.mergedIntoId),
    });
    return {
      subject,
      text: mail.text,
      html: renderCustomerMail({ subject, reference: ref, heading: mail.heading, about: request.subject, stage: mailStage(request), blocks: mail.blocks, preview: mail.preview, instanceName: instance.name, logo, colours, footnote: footnote(event, ref, settings.oneMailThread) }),
    };
  };
}

/**
 * The HTML mail's paragraphs (Phase 169): a template paragraph that is only the placeholder of
 * a formatted field (comment.body, request.description, request.resolution) carries that
 * field's formatting, cleaned again here; every other paragraph is plain text, as before.
 */
export function htmlParagraphs(
  template: string,
  values: Record<string, string | null | undefined>,
  htmlValues: Record<string, string | null | undefined>,
  /** Phase 343: the request whose Approve and Reject buttons a {{approval.buttons}} paragraph shows. */
  requestNumber?: number,
  /** Phase 420: the attachments whose pictures the mail carries; any other picture is told in words. */
  carried: string[] = [],
) {
  return template.split(/\n{2,}/).flatMap((p): (string | { html: string })[] => {
    const only = /^\s*\{\{\s*([\w.]+)\s*\}\}\s*$/.exec(p);
    // Built from the request number only, so no value passed to the template can change the buttons.
    if (only?.[1] === BUTTONS_PLACEHOLDER && requestNumber !== undefined) return [{ html: approvalButtonsHtml(requestNumber) }];
    // Phase 419: a table keeps its borders in a mail program, which reads no style sheet.
    const html = only && htmlValues[only[1]] ? mailReadyHtml(sanitizeRichHtml(htmlValues[only[1]] as string, { pictures: true }), carried) : "";
    return html ? [{ html }] : renderTemplate(p, values).split(/\n{2,}/);
  });
}


/** Whether the junk notification filter matches this request (a match means: send nothing). */
async function isJunk(tx: Tx, request: NotifiableRequest) {
  const junk = (await getSetting("notifications", tx)).junkCriteria;
  if (!junk.conditions.length) return false;
  const r = request as unknown as Record<string, unknown> & { requester?: { email?: string } };
  const subject = { ...r, requesterEmail: r.requester?.email ?? "", to: r.emailTo ?? [], cc: r.emailCc ?? [] } as unknown as CriteriaSubject;
  return evaluateCriteria(junk, subject);
}

/** Phase 442: an automatic mail to a customer about a request raised before the day those mails start from. */
export async function isHeldAsOld(tx: Tx, event: string, request: { createdAt: Date }) {
  return isCustomerMail(event) && heldAsOld(event, request.createdAt, (await getSetting("customerMail", tx)).raisedFrom, appTimeZone());
}

/**
 * The addresses of the technicians picked on a request rule (or its default), still active
 * technicians, without the person acting.
 */
export async function pickedTechnicianEmails(tx: Tx, event: string, actorId: string | null) {
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event);
  if (!def) return [];
  const row = await tx.notificationTemplate.findUnique({ where: { event }, select: { recipients: true } });
  const ids = pickedFor(def, row).filter((id) => id !== actorId);
  if (!ids.length) return [];
  return (await tx.user.findMany({ where: { id: { in: ids }, isActive: true, userType: "TECHNICIAN" }, select: { email: true } })).map((u) => u.email);
}
