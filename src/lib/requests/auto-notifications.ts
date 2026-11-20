// Phase 239: the reference's "Auto Notifications" in a request's conversation: the mails a
// notification rule sent about the request (Setup > Notification templates: received, assigned,
// escalations, approvals, notes, surveys and the rest). Emails are what people wrote: a technician's
// reply is mailed by the "Technician reply" rule, and shows as the reply itself, so its mail is left
// out here. Mail sent by hand (Forward, Email the technician) has no rule and stays out too. Pure.
import { NOTIFICATION_EVENTS } from "./notification-events";

/** The rule whose mail is the reply in the conversation (shown under Emails). */
const REPLY_EVENTS: ReadonlySet<string> = new Set(["request.reply.requester"]);

/** Whether a mail sent by this rule shows as an Auto notification. */
export const isAutoNotification = (event: string | null | undefined): event is string => Boolean(event) && !REPLY_EVENTS.has(event!);

/** The rules to leave out of a query for them. */
export const NOT_AUTO_NOTIFICATION_EVENTS = [...REPLY_EVENTS];

/** The rule's name as Setup lists it, or its key when it is not known (an older rule). */
export const autoNotificationLabel = (event: string) => NOTIFICATION_EVENTS.find((e) => e.event === event)?.label ?? event;

/**
 * A survey mail's link answers the survey as the requester, so it is never shown to the desk:
 * any survey link in the text reads as a note instead.
 */
export function withoutPersonalLinks(text: string) {
  return text.replace(/\bhttps?:\/\/\S*?\/survey\/[A-Za-z0-9_-]+/g, "(the requester's own survey link, not shown)");
}

export type AutoNotificationRow = { id: string; notificationEvent: string | null; subject: string; textBody: string | null; toAddresses: string[]; ccAddresses: string[]; createdAt: Date };
export type AutoNotification = { id: string; event: string; label: string; at: Date; subject: string; body: string; to: string[] };

/**
 * One entry per notification, oldest first. A notification goes out as one mail per date format and
 * time zone among its readers (with their own dates in it), so the mails of one rule queued in the same
 * second read as one entry with every reader named (blind copies never are).
 */
export function groupAutoNotifications(rows: AutoNotificationRow[]): AutoNotification[] {
  const out = new Map<string, AutoNotification>();
  for (const r of [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    if (!isAutoNotification(r.notificationEvent)) continue;
    const key = `${r.notificationEvent}|${Math.floor(r.createdAt.getTime() / 1000)}`;
    const named = [...r.toAddresses, ...r.ccAddresses];
    const seen = out.get(key);
    if (seen) {
      seen.to = [...new Set([...seen.to, ...named])];
      continue;
    }
    out.set(key, {
      id: r.id,
      event: r.notificationEvent,
      label: autoNotificationLabel(r.notificationEvent),
      at: r.createdAt,
      subject: withoutPersonalLinks(r.subject),
      body: withoutPersonalLinks(r.textBody ?? ""),
      to: [...new Set(named)],
    });
  }
  return [...out.values()];
}
