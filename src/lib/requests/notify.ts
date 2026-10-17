// Renders notification templates and queues the emails in the outbox.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { enqueueEmail, renderEmailHtml, requestThreadId } from "@/lib/mail/outbox";
import { formatDateTime } from "@/lib/time";
import { NOTIFICATION_EVENTS, renderTemplate } from "./notification-events";
import { formatRef } from "./ref";

type Tx = Prisma.TransactionClient | typeof db;

export const NOTIFY_INCLUDE = {
  requester: { select: { id: true, name: true, email: true, isActive: true } },
  technician: { select: { id: true, name: true, email: true, isActive: true } },
  group: { select: { id: true, name: true, email: true } },
  status: { select: { name: true } },
  priority: { select: { name: true } },
  site: { select: { timeZone: true } },
} satisfies Prisma.RequestInclude;

export type NotifiableRequest = Prisma.RequestGetPayload<{ include: typeof NOTIFY_INCLUDE }>;

const appUrl = () => process.env.APP_URL ?? "http://localhost:3000";

export function placeholderValues(
  request: NotifiableRequest,
  prefixes: { incidentPrefix: string; servicePrefix: string },
  extra: Record<string, string | null | undefined> = {},
) {
  const ref = formatRef(request, prefixes);
  return {
    "request.ref": ref,
    "request.subject": request.subject,
    "request.description": request.description ?? "",
    "request.status": request.status.name,
    "request.priority": request.priority?.name ?? "Not set",
    "request.dueBy": request.resolutionDueAt ? formatDateTime(request.resolutionDueAt, request.site?.timeZone) : "Not set",
    "request.link": `${appUrl()}/requests/${request.number}`,
    // The requester portal request page arrives with Stage 2; until then requesters reply by email.
    "request.portalLink": "",
    "approvals.link": `${appUrl()}/approvals`,
    "request.resolution": request.resolution ?? "",
    "requester.name": request.requester.name,
    "technician.name": request.technician?.name ?? "Unassigned",
    "group.name": request.group?.name ?? "No group",
    ...extra,
  };
}

/**
 * Sends one notification event about a request to the given addresses.
 * Disabled templates and empty recipient lists are skipped silently.
 */
export async function notifyRequest(
  tx: Tx,
  event: string,
  request: NotifiableRequest,
  to: (string | null | undefined)[],
  prefixes: { incidentPrefix: string; servicePrefix: string },
  extra: Record<string, string | null | undefined> = {},
  options: { cc?: string[]; overrideSubject?: string; overrideBody?: string } = {},
) {
  const recipients = [...new Set(to.filter((x): x is string => Boolean(x)).map((x) => x.toLowerCase()))];
  if (recipients.length === 0) return;

  let subjectTpl = options.overrideSubject;
  let bodyTpl = options.overrideBody;
  if (!subjectTpl || !bodyTpl) {
    const template =
      (await tx.notificationTemplate.findUnique({ where: { event } })) ??
      NOTIFICATION_EVENTS.find((e) => e.event === event) ??
      null;
    if (!template || ("enabled" in template && !template.enabled)) return;
    subjectTpl ??= template.subject;
    bodyTpl ??= template.body;
  }

  const values = placeholderValues(request, prefixes, extra);
  const subject = renderTemplate(subjectTpl, values).replace(/\s+/g, " ").trim();
  const text = renderTemplate(bodyTpl, values);
  const thread = requestThreadId(request.id);
  await enqueueEmail(
    {
      to: recipients,
      cc: options.cc,
      subject,
      text,
      html: renderEmailHtml(subject, text.split(/\n{2,}/)),
      entityType: "Request",
      entityId: request.id,
      inReplyTo: thread,
      references: thread,
    },
    tx,
  );
}
