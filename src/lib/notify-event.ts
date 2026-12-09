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
  entity: {
    entityType: string;
    entityId: string;
    link?: { label: string; url: string } | null;
    autoReply?: boolean;
    /**
     * Phase 349: decision buttons (src/lib/decision-buttons.ts), after the template's text and the link, so
     * the bell notice made from the mail still opens the link. With no link, My approvals focused on the
     * record (no decision chosen) becomes the link.
     */
    buttons?: { text: string; html: string; focusUrl: string } | null;
  },
) {
  const recipients = [...new Set(to.filter((x): x is string => Boolean(x)).map((x) => x.toLowerCase()))];
  if (!recipients.length) return false;
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event);
  if (!def) throw new Error(`Unknown notification event "${event}".`);
  const row = await tx.notificationTemplate.findUnique({ where: { event } });
  if (row && !row.enabled) return false;
  if (!row && def.defaultEnabled === false) return false;
  const link = entity.link ?? (entity.buttons ? { label: "Open my approvals", url: entity.buttons.focusUrl } : null);
  const buttons = entity.buttons ?? null;
  // Values that depend on the reader (dates in their own format and zone) render once per group of readers.
  await enqueueEmailFor(
    // Phase 239: the mail keeps which rule sent it (a request's conversation shows these as Auto notifications).
    { to: recipients, entityType: entity.entityType, entityId: entity.entityId, autoReply: entity.autoReply, notificationEvent: event },
    (person) => {
      const v = typeof values === "function" ? values(person) : values;
      const subject = renderTemplate(row?.subject ?? def.subject, v).replace(/\s+/g, " ").trim();
      const text = renderTemplate(row?.body ?? def.body, v);
      const linked = link ? `${text}\n\n${link.url}` : text;
      const full = buttons ? `${linked}\n\n${buttons.text}` : linked;
      const paragraphs: (string | { html: string })[] = text.split(/\n{2,}/);
      if (buttons) paragraphs.push({ html: buttons.html });
      return { subject, text: full, html: renderEmailHtml(subject, paragraphs, link ?? undefined) };
    },
    tx,
  );
  return true;
}
