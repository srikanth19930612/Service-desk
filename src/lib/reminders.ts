// Personal reminders: a note and a time, optionally about a request, problem, change or release.
// At its time the person gets a notice in the bell; when they chose "email me before", the
// worker also emails them that long ahead (an email at the time stands in for the notice).
// A reminder stays open, and listed, until the person marks it completed or deletes it.
import { DateTime } from "luxon";
import * as z from "zod";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { noticeFor } from "@/lib/notifications";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { EMAIL_BEFORE, emailBeforeLabel } from "@/lib/reminder-options";
import { appTimeZone, formatDateTimeFor } from "@/lib/time";

export { EMAIL_BEFORE, emailBeforeLabel };

const MAX_AHEAD_DAYS = 366;
const MAX_OPEN = 200;

export class ReminderError extends Error {
  constructor(
    message: string,
    public field?: "note" | "remindAt",
  ) {
    super(message);
  }
}

/** datetime-local input (no zone) read in the given zone (the person's own, else the service desk's). */
const remindTimeIn = (zone: string) => z
  .string()
  .min(1, { error: "Pick a date and time." })
  .transform((v, ctx) => {
    const d = DateTime.fromISO(v, { zone });
    if (!d.isValid) {
      ctx.addIssue({ code: "custom", message: "Pick a date and time." });
      return z.NEVER;
    }
    if (d > DateTime.now().plus({ days: MAX_AHEAD_DAYS })) {
      ctx.addIssue({ code: "custom", message: "Within a year from now." });
      return z.NEVER;
    }
    return d.toJSDate();
  });

const emailBefore = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (!v) return null;
    if (!EMAIL_BEFORE.some((o) => o.value === v)) {
      ctx.addIssue({ code: "custom", message: "Pick one of the choices." });
      return z.NEVER;
    }
    return Number(v);
  });

const note = z.string().trim().min(1, { error: "Say what to remind you about." }).max(500);

const isFuture = (d: Date) => d.getTime() >= Date.now() + 60_000;

/** The reminder forms' schemas, reading the time in `zone` (a person's own, else the service desk's). */
export function reminderSchemas(zone: string = appTimeZone()) {
  const remindTime = remindTimeIn(zone);
  return {
    /** A new reminder: the time must be in the future. */
    ReminderSchema: z.object({ note, remindAt: remindTime.refine(isFuture, { error: "Pick a time in the future." }), emailBefore }),
    /** Editing: a past time may stay as it was (checked in updateReminder). */
    ReminderEditSchema: z.object({ note, remindAt: remindTime, emailBefore }),
  };
}
/** The schemas in the service desk's zone. */
export const { ReminderSchema, ReminderEditSchema } = reminderSchemas();

export type ReminderInput = { note: string; remindAt: Date; emailBefore?: number | null };

const emailAtFor = (remindAt: Date, minutes: number | null | undefined) => (minutes === null || minutes === undefined ? null : new Date(remindAt.getTime() - minutes * 60_000));

export async function addReminder(
  userId: string,
  input: ReminderInput,
  requestId: string | null = null,
  problemId: string | null = null,
  /** A change or release instead (one record per reminder). */
  other: { changeId?: string | null; releaseId?: string | null } = {},
) {
  // Past-due reminders waiting to be completed do not count: they would lock people out.
  const open = await db.reminder.count({ where: { userId, completedAt: null, remindAt: { gt: new Date() } } });
  if (open >= MAX_OPEN) throw new ReminderError(`You already have ${MAX_OPEN} reminders waiting. Complete or delete some first.`);
  const about = requestId ? { requestId } : problemId ? { problemId } : other.changeId ? { changeId: other.changeId } : other.releaseId ? { releaseId: other.releaseId } : {};
  const minutes = input.emailBefore ?? null;
  return db.reminder.create({ data: { userId, ...about, note: input.note, remindAt: input.remindAt, emailBefore: minutes, emailAt: emailAtFor(input.remindAt, minutes) } });
}

/**
 * Edits one of the person's own reminders. A new time or a new "email me before" makes it
 * ring (and email) again; an unchanged past time may stay. Returns false when it is not theirs.
 */
export async function updateReminder(userId: string, id: string, input: ReminderInput) {
  const r = await db.reminder.findFirst({ where: { id, userId } });
  if (!r) return false;
  const minutes = input.emailBefore ?? null;
  const moved = r.remindAt.getTime() !== input.remindAt.getTime();
  if (moved && !isFuture(input.remindAt)) throw new ReminderError("Pick a time in the future.", "remindAt");
  const again = moved || r.emailBefore !== minutes;
  await db.reminder.update({
    where: { id },
    data: { note: input.note, remindAt: input.remindAt, emailBefore: minutes, emailAt: emailAtFor(input.remindAt, minutes), ...(again ? { sentAt: null, emailedAt: null } : {}) },
  });
  return true;
}

/** Only the owner can remove a reminder. */
export async function deleteReminder(userId: string, id: string) {
  return (await deleteReminders(userId, [id])) > 0;
}

export async function deleteReminders(userId: string, ids: string[]) {
  if (ids.length === 0) return 0;
  const { count } = await db.reminder.deleteMany({ where: { id: { in: ids.slice(0, MAX_OPEN) }, userId } });
  return count;
}

/** "Modify reminder state to": Completed or Open, on the person's own reminders only. */
export async function setRemindersCompleted(userId: string, ids: string[], completed: boolean) {
  if (ids.length === 0) return 0;
  const { count } = await db.reminder.updateMany({
    where: { id: { in: ids.slice(0, MAX_OPEN) }, userId, completedAt: completed ? null : { not: null } },
    data: { completedAt: completed ? new Date() : null },
  });
  return count;
}

export type ReminderState = "open" | "completed" | "all";
export const readReminderState = (v: unknown): ReminderState => (v === "completed" || v === "all" ? v : "open");

export const myReminders = (userId: string, opts: { state?: ReminderState; requestId?: string; problemId?: string; changeId?: string; releaseId?: string; take?: number } = {}) =>
  db.reminder.findMany({
    where: {
      userId,
      ...((opts.state ?? "open") === "open" ? { completedAt: null } : opts.state === "completed" ? { completedAt: { not: null } } : {}),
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

export const myReminder = (userId: string, id: string) => db.reminder.findFirst({ where: { id, userId } });

const DUE_INCLUDE = {
  user: { select: { email: true, isActive: true, userType: true, dateTimeFormat: true } },
  request: { select: { id: true, number: true, kind: true, subject: true, isDeleted: true } },
  problem: { select: { number: true, title: true, isDeleted: true } },
  change: { select: { number: true, title: true, isDeleted: true } },
  release: { select: { number: true, title: true, isDeleted: true } },
} as const;

/**
 * Sends what is due, each once: the emails (at emailAt), then the bell notices (at remindAt)
 * of reminders that do not email at the time. Each is claimed with a guarded update in the
 * same transaction as its email or notice, so two workers never both send it and a failed
 * send retries. Completed reminders get neither.
 */
export async function sendDueReminders(now = new Date()) {
  const [emails, notices] = await Promise.all([
    db.reminder.findMany({ where: { completedAt: null, emailedAt: null, emailAt: { lte: now } }, orderBy: { emailAt: "asc" }, take: 200, include: DUE_INCLUDE }),
    db.reminder.findMany({
      where: { completedAt: null, sentAt: null, remindAt: { lte: now }, OR: [{ emailBefore: null }, { emailBefore: { gt: 0 } }] },
      orderBy: { remindAt: "asc" },
      take: 200,
      include: DUE_INCLUDE,
    }),
  ]);
  if (emails.length === 0 && notices.length === 0) return { reminders: 0 };
  const [settings, itsm] = await Promise.all([getSetting("requests"), getSetting("itsm")]);

  type Due = (typeof emails)[number];
  const describe = (r: Due) => {
    const technician = r.user.userType === "TECHNICIAN";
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
    const path = req ? `${technician ? "/requests" : "/portal/requests"}/${req.number}` : record && technician ? record.path : technician ? "/reminders" : "/portal/reminders";
    const about = req ? `About ${ref}: ${req.subject}` : record ? `About ${ref}: ${record.title}` : null;
    return { ref, path, about };
  };

  let handled = 0;
  for (const r of emails) {
    await db.$transaction(async (tx) => {
      // An email at the time is also the reminder's notice.
      const atTheTime = r.emailBefore === 0;
      const claim = await tx.reminder.updateMany({ where: { id: r.id, emailedAt: null, completedAt: null }, data: { emailedAt: now, ...(atTheTime ? { sentAt: now } : {}) } });
      if (claim.count === 0 || !r.user.isActive || !r.user.email) return;
      const { ref, path, about } = describe(r);
      const url = `${appUrl()}${path}`;
      const lines = [r.note, ...(about ? [about] : []), atTheTime ? `Set for ${formatDateTimeFor(r.user, r.remindAt)}.` : `Due ${formatDateTimeFor(r.user, r.remindAt)}.`];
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
      handled++;
    });
  }
  for (const r of notices) {
    await db.$transaction(async (tx) => {
      const claim = await tx.reminder.updateMany({ where: { id: r.id, sentAt: null, completedAt: null }, data: { sentAt: now } });
      if (claim.count === 0) return;
      const { path, about } = describe(r);
      if (await noticeFor(tx, r.userId, { title: `Reminder: ${r.note.slice(0, 120)}`, body: about, link: path, entityType: "Reminder", entityId: r.id })) handled++;
    });
  }
  return { reminders: handled };
}
