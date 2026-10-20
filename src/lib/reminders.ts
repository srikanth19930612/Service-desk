// Personal reminders: a note and a time, optionally about a request, problem, change or release. The worker emails the
// person when it is due (which also rings their bell), once.
import { DateTime } from "luxon";
import * as z from "zod";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { appTimeZone, formatDateTime } from "@/lib/time";

const MAX_AHEAD_DAYS = 366;
const MAX_OPEN = 200;

export class ReminderError extends Error {}

/** datetime-local input (no zone) read in the service desk's zone; must be in the future. */
export const ReminderSchema = z.object({
  note: z.string().trim().min(1, { error: "Say what to remind you about." }).max(500),
  remindAt: z
    .string()
    .min(1, { error: "Pick a date and time." })
    .transform((v, ctx) => {
      const d = DateTime.fromISO(v, { zone: appTimeZone() });
      if (!d.isValid) {
        ctx.addIssue({ code: "custom", message: "Pick a date and time." });
        return z.NEVER;
      }
      const now = DateTime.now();
      if (d < now.plus({ minutes: 1 })) {
        ctx.addIssue({ code: "custom", message: "Pick a time in the future." });
        return z.NEVER;
      }
      if (d > now.plus({ days: MAX_AHEAD_DAYS })) {
        ctx.addIssue({ code: "custom", message: "Within a year from now." });
        return z.NEVER;
      }
      return d.toJSDate();
    }),
});

export async function addReminder(
  userId: string,
  input: z.output<typeof ReminderSchema>,
  requestId: string | null = null,
  problemId: string | null = null,
  /** A change or release instead (one record per reminder). */
  other: { changeId?: string | null; releaseId?: string | null } = {},
) {
  const open = await db.reminder.count({ where: { userId, sentAt: null } });
  if (open >= MAX_OPEN) throw new ReminderError(`You already have ${MAX_OPEN} reminders waiting. Remove some first.`);
  const about = requestId ? { requestId } : problemId ? { problemId } : other.changeId ? { changeId: other.changeId } : other.releaseId ? { releaseId: other.releaseId } : {};
  return db.reminder.create({ data: { userId, ...about, note: input.note, remindAt: input.remindAt } });
}

/** Only the owner can remove a reminder. */
export async function deleteReminder(userId: string, id: string) {
  const { count } = await db.reminder.deleteMany({ where: { id, userId } });
  return count > 0;
}

export const myReminders = (userId: string, opts: { requestId?: string; problemId?: string; changeId?: string; releaseId?: string; take?: number } = {}) =>
  db.reminder.findMany({
    where: {
      userId,
      sentAt: null,
      ...(opts.requestId ? { requestId: opts.requestId } : {}),
      ...(opts.problemId ? { problemId: opts.problemId } : {}),
      ...(opts.changeId ? { changeId: opts.changeId } : {}),
      ...(opts.releaseId ? { releaseId: opts.releaseId } : {}),
    },
    orderBy: { remindAt: "asc" },
    take: opts.take ?? 100,
    include: {
      request: { select: { number: true, kind: true, subject: true } },
      problem: { select: { number: true, title: true } },
      change: { select: { number: true, title: true } },
      release: { select: { number: true, title: true } },
    },
  });

/**
 * Sends every due reminder once. Each is claimed by setting sentAt with a guarded update in the
 * same transaction as its email, so two workers never both send it and a failed send retries.
 */
export async function sendDueReminders(now = new Date()) {
  const due = await db.reminder.findMany({
    where: { sentAt: null, remindAt: { lte: now } },
    orderBy: { remindAt: "asc" },
    take: 200,
    include: {
      user: { select: { email: true, isActive: true, userType: true } },
      request: { select: { id: true, number: true, kind: true, subject: true, isDeleted: true } },
      problem: { select: { number: true, title: true, isDeleted: true } },
      change: { select: { number: true, title: true, isDeleted: true } },
      release: { select: { number: true, title: true, isDeleted: true } },
    },
  });
  if (due.length === 0) return { reminders: 0 };
  const [settings, itsm] = await Promise.all([getSetting("requests"), getSetting("itsm")]);
  let sent = 0;
  for (const r of due) {
    await db.$transaction(async (tx) => {
      const claim = await tx.reminder.updateMany({ where: { id: r.id, sentAt: null }, data: { sentAt: now } });
      if (claim.count === 0 || !r.user.isActive || !r.user.email) return;
      const req = r.request && !r.request.isDeleted ? r.request : null;
      // A problem, change or release: its prefix, its page and its title.
      const record =
        r.problem && !r.problem.isDeleted
          ? { ref: `${itsm.problemPrefix}${r.problem.number}`, path: `/problems/${r.problem.number}`, title: r.problem.title }
          : r.change && !r.change.isDeleted
            ? { ref: `${itsm.changePrefix}${r.change.number}`, path: `/changes/${r.change.number}`, title: r.change.title }
            : r.release && !r.release.isDeleted
              ? { ref: `${itsm.releasePrefix}${r.release.number}`, path: `/releases/${r.release.number}`, title: r.release.title }
              : null;
      const ref = req ? formatRef(req, settings) : (record?.ref ?? null);
      const url = req ? `${appUrl()}${r.user.userType === "TECHNICIAN" ? "/requests" : "/portal/requests"}/${req.number}` : record ? `${appUrl()}${record.path}` : `${appUrl()}/reminders`;
      const about = req ? [`About ${ref}: ${req.subject}`] : record ? [`About ${ref}: ${record.title}`] : [];
      const lines = [r.note, ...about, `Set for ${formatDateTime(r.remindAt)}.`];
      await enqueueEmail(
        {
          to: [r.user.email],
          subject: `Reminder: ${r.note.slice(0, 120)}`,
          text: `${lines.join("\n\n")}\n\n${url}`,
          html: renderEmailHtml("Reminder", lines, { label: ref ? `Open ${ref}` : "Your reminders", url }),
          // Not "Request": a reply to a reminder must not land on the request's conversation.
          entityType: "Reminder",
          entityId: r.id,
        },
        tx,
      );
      sent++;
    });
  }
  return { reminders: sent };
}
