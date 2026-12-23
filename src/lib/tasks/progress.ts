// Phase 187: a task's Progress, as the reference's task page shows it: how far the task is ahead
// of its scheduled end or behind it ("12 days 5 hrs 57 mins delay"), or "No due date set". A task
// that is done is measured at its actual end (the reference was not seen for that case). Pure.
import { DateTime } from "luxon";

/** "12 days 5 hrs 57 mins", "1 day 1 min": days, hours and minutes, leaving out the parts that are 0. */
export function spanText(minutes: number) {
  const d = Math.floor(minutes / (24 * 60));
  const h = Math.floor((minutes % (24 * 60)) / 60);
  const m = minutes % 60;
  const part = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : "");
  return [part(d, "day", "days"), part(h, "hr", "hrs"), part(m, "min", "mins")].filter(Boolean).join(" ");
}

/**
 * Progress against the scheduled end: ahead of it, behind it ("delay"), on schedule within a
 * minute, or "No due date set" without one. `doneAt` is when a finished task ended.
 */
export function taskProgress(end: Date | null | undefined, now: Date, doneAt?: Date | null): { text: string; late: boolean } {
  if (!end) return { text: "No due date set", late: false };
  const diff = (doneAt ?? now).getTime() - end.getTime();
  const minutes = Math.floor(Math.abs(diff) / 60_000);
  if (minutes < 1) return { text: "On schedule", late: false };
  return diff > 0 ? { text: `${spanText(minutes)} delay`, late: true } : { text: `${spanText(minutes)} ahead`, late: false };
}

/**
 * The end of a calendar day kept at UTC midnight (a project task's due date) for someone in `zone`:
 * the next midnight there. A task due on the 20th is on time all through the 20th, as the project's
 * Summary and Milestones count it.
 */
export function endOfDay(day: Date, zone: string) {
  return DateTime.fromISO(day.toISOString().slice(0, 10), { zone }).plus({ days: 1 }).toJSDate();
}

/** Phase 411: the start of such a day for someone in `zone`: the midnight there that begins it. */
export function startOfDay(day: Date, zone: string) {
  return DateTime.fromISO(day.toISOString().slice(0, 10), { zone }).toJSDate();
}

/** Phase 411: whether such a day is over for someone in `zone`, so that a task due on it is late. */
export const dayIsOver = (day: Date, now: Date, zone: string) => endOfDay(day, zone) <= now;

/** Phase 411: the day it is now in `zone`, kept as such days are (UTC midnight): a day before it is over there. */
export const todayIn = (now: Date, zone: string) => new Date(`${DateTime.fromJSDate(now, { zone }).toISODate()}T00:00:00Z`);

type ProgressTask = {
  status: string;
  /** Request and work tasks: date and time fields. */
  scheduledEnd?: Date | null;
  dueAt?: Date | null;
  /** Project tasks: the scheduled end, a calendar day. */
  dueDate?: Date | null;
  actualEnd: Date | null;
  completedAt?: Date | null;
  updatedAt: Date;
};

/**
 * The task page's Progress for any kind of task: against the scheduled end (a project task's due
 * day, to its end in `zone`; else the scheduled end, or the due date when there is none). A closed
 * task is measured when it ended: its actual end, when it was completed, or (a task canceled with
 * neither) when it was last changed, so it does not keep ageing like an open one.
 */
export function taskPageProgress(kind: "request" | "work" | "project", t: ProgressTask, now: Date, zone: string) {
  const end = kind === "project" ? (t.dueDate ? endOfDay(t.dueDate, zone) : null) : (t.scheduledEnd ?? t.dueAt ?? null);
  const closed = t.status === "COMPLETED" || t.status === "CANCELED";
  return taskProgress(end, now, closed ? (t.actualEnd ?? t.completedAt ?? t.updatedAt) : null);
}
