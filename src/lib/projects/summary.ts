// Phase 148: the figures of a project's Summary tab and its side panel, as in the reference.
// Read off the reference: an open milestone or task is overdue once the day of its scheduled
// end has passed, on track otherwise (none here without an end: we count those on track); a
// closed one was completed on time when it ended no later than the day it was due. The side
// panel's progress counts the days to the project's scheduled end, or past it. Completing a
// task or milestone records its actual end (Phase 148); one completed before without an
// actual end counts as on time.
import { DateTime } from "luxon";

/** The calendar day of a moment in a time zone ("2026-11-02"). Pure. */
export const dayIn = (d: Date, zone?: string) => DateTime.fromJSDate(d, { zone }).toISODate()!;
/** Scheduled dates are calendar days kept at UTC midnight. Pure. */
const scheduledDay = (d: Date) => d.toISOString().slice(0, 10);

type Item = { due: Date | null; done: boolean; end?: Date | null };

/** Open items split by their scheduled end: overdue once that day is before `today`. Pure. */
export function dueSplit(items: Item[], today: string) {
  const open = items.filter((i) => !i.done);
  const overdue = open.filter((i) => i.due && scheduledDay(i.due) < today).length;
  return { onTrack: open.length - overdue, overdue };
}

/** Completed items split by whether they ended (in `zone`) after the day they were due. Pure. */
export function completedSplit(items: Item[], zone?: string) {
  const done = items.filter((i) => i.done);
  const late = done.filter((i) => i.due && i.end && dayIn(i.end, zone) > scheduledDay(i.due)).length;
  return { onTime: done.length - late, late };
}

/** The person's own tasks: all, still open, completed. Pure. */
export function myTaskCounts(tasks: { ownerId: string | null; status: string }[], userId: string) {
  const mine = tasks.filter((t) => t.ownerId === userId);
  const completed = mine.filter((t) => t.status === "COMPLETED").length;
  return { total: mine.length, pending: mine.length - completed, completed };
}

/** Counts by a key, in the order the keys first appear (or `order` where given). Pure. */
export function countBy<T>(items: T[], key: (i: T) => string, order: string[] = []) {
  const counts = new Map<string, number>(order.map((k) => [k, 0]));
  for (const i of items) counts.set(key(i), (counts.get(key(i)) ?? 0) + 1);
  return [...counts].filter(([, n]) => n > 0).map(([k, n]) => ({ key: k, count: n }));
}

/**
 * The side panel's progress: days left to the scheduled end (ahead), or days past it (late),
 * for a project still open; null when it is complete or has no scheduled end. Pure.
 */
export function scheduleProgress(endDate: Date | null, complete: boolean, today: string) {
  if (complete || !endDate) return null;
  const days = Math.round((Date.parse(`${scheduledDay(endDate)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return days >= 0 ? { days, late: false } : { days: -days, late: true };
}

/** "1 day ahead", "Due today", "5 days late". Pure. */
export function progressLabel(p: { days: number; late: boolean }) {
  if (!p.days) return "Due today";
  return `${p.days} ${p.days === 1 ? "day" : "days"} ${p.late ? "late" : "ahead"}`;
}

/** "17% completed" of `done` out of `total` (0 when there is nothing). Pure. */
export const percentOf = (done: number, total: number) => (total ? Math.round((done / total) * 100) : 0);
