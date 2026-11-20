// Notification rules for records other than requests (problems, changes, releases, purchase
// orders, contracts, assets): the admin switches each event on or off and edits its text under
// Admin > Notification templates; the modules call this with the values the text can use.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { renderEmailHtml } from "@/lib/mail/outbox";
import { enqueueEmailFor, type MailPerson } from "@/lib/mail/personal";
import { NOTIFICATION_EVENTS, renderTemplate } from "@/lib/requests/notification-events";

type Tx = Prisma.TransactionClient | typeof db;

/**
 * Sends one event's email to the given addresses, with the admin's template (or the default).
 * Returns false when the event is switched off or nobody is to be told.
 */
export async function notifyEvent(
  tx: Tx,
  event: string,
  values: Record<string, string | null | undefined> | ((person: MailPerson | null) => Record<string, string | null | undefined>),
  to: (string | null | undefined)[],
  entity: { entityType: string; entityId: string; link?: { label: string; url: string } | null; autoReply?: boolean },
) {
  const recipients = [...new Set(to.filter((x): x is string => Boolean(x)).map((x) => x.toLowerCase()))];
  if (!recipients.length) return false;
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event);
  if (!def) throw new Error(`Unknown notification event "${event}".`);
  const row = await tx.notificationTemplate.findUnique({ where: { event } });
  if (row && !row.enabled) return false;
  if (!row && def.defaultEnabled === false) return false;
  // Values that depend on the reader (dates in their own format and zone) render once per group of readers.
  await enqueueEmailFor(
    // Phase 239: the mail keeps which rule sent it (a request's conversation shows these as Auto notifications).
    { to: recipients, entityType: entity.entityType, entityId: entity.entityId, autoReply: entity.autoReply, notificationEvent: event },
    (person) => {
      const v = typeof values === "function" ? values(person) : values;
      const subject = renderTemplate(row?.subject ?? def.subject, v).replace(/\s+/g, " ").trim();
      const text = renderTemplate(row?.body ?? def.body, v);
      return { subject, text: entity.link ? `${text}\n\n${entity.link.url}` : text, html: renderEmailHtml(subject, text.split(/\n{2,}/), entity.link ?? undefined) };
    },
    tx,
  );
  return true;
}
