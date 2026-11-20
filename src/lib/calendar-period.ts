// The period a month or week calendar shows (Phase 142, shared by the change and release
// calendars), and the reference's periods for the Approved changes panel.
import { DateTime } from "luxon";

export type CalendarView = "month" | "week";

export type CalendarPeriod = {
  view: CalendarView;
  /** The day asked for (or today); the week shown in the week view. */
  anchor: DateTime;
  month: DateTime;
  gridStart: DateTime;
  /** The day after the last day shown. */
  gridEnd: DateTime;
  weeks: DateTime[];
  title: string;
  previous: string;
  next: string;
};

/** The first day of `d`'s week, weeks starting on `first` (luxon weekday, 1 = Monday). */
export const weekStartOf = (d: DateTime, first: number) => d.startOf("day").minus({ days: (d.weekday - first + 7) % 7 });

/**
 * The calendar's period from its `view` and `date` (yyyy-MM-dd or yyyy-MM) parameters: a month
 * runs whole weeks from the week of its first day to the week of its last.
 */
export function calendarPeriod(params: { view?: unknown; date?: unknown }, zone: string, first: number, now: DateTime = DateTime.now()): CalendarPeriod {
  const view: CalendarView = params.view === "week" ? "week" : "month";
  const asked = typeof params.date === "string" && /^\d{4}-\d{2}(-\d{2})?$/.test(params.date) ? DateTime.fromISO(params.date, { zone }) : null;
  const anchor = (asked?.isValid ? asked : now.setZone(zone)).startOf("day");
  const month = anchor.startOf("month");
  const gridStart = view === "week" ? weekStartOf(anchor, first) : weekStartOf(month, first);
  const gridEnd = view === "week" ? gridStart.plus({ days: 7 }) : weekStartOf(month.endOf("month"), first).plus({ days: 7 });
  const weeks: DateTime[] = [];
  for (let w = gridStart; w < gridEnd; w = w.plus({ days: 7 })) weeks.push(w);
  const step = view === "week" ? { weeks: 1 } : { months: 1 };
  return {
    view,
    anchor,
    month,
    gridStart,
    gridEnd,
    weeks,
    title: view === "week" ? `${gridStart.toFormat("d LLLL yyyy")} – ${gridStart.plus({ days: 6 }).toFormat("d LLLL yyyy")}` : month.toFormat("LLLL yyyy"),
    previous: anchor.minus(step).toISODate()!,
    next: anchor.plus(step).toISODate()!,
  };
}

export const APPROVED_PERIODS = {
  today: "Today",
  this_week: "This week",
  next_week: "Next week",
  this_month: "This month",
  next_month: "Next month",
  next_7: "Next 7 days",
  next_15: "Next 15 days",
  next_30: "Next 30 days",
} as const;
export type ApprovedPeriod = keyof typeof APPROVED_PERIODS;
export const isApprovedPeriod = (v: unknown): v is ApprovedPeriod => typeof v === "string" && v in APPROVED_PERIODS;

/** From and to (exclusive) of an Approved changes period; "Next N days" counts today. */
export function approvedPeriodRange(key: ApprovedPeriod, now: DateTime, first: number) {
  const today = now.startOf("day");
  const week = weekStartOf(today, first);
  const span = (from: DateTime, to: DateTime) => ({ from: from.toJSDate(), to: to.toJSDate() });
  switch (key) {
    case "today":
      return span(today, today.plus({ days: 1 }));
    case "this_week":
      return span(week, week.plus({ weeks: 1 }));
    case "next_week":
      return span(week.plus({ weeks: 1 }), week.plus({ weeks: 2 }));
    case "this_month":
      return span(today.startOf("month"), today.startOf("month").plus({ months: 1 }));
    case "next_month":
      return span(today.startOf("month").plus({ months: 1 }), today.startOf("month").plus({ months: 2 }));
    default:
      return span(today, today.plus({ days: Number(key.slice(5)) }));
  }
}

/**
 * Phase 267: where a timed entry's bar ends on a calendar: a moment before its end, so one ending at
 * midnight does not take the next day (as the change windows are drawn); its card keeps the real end.
 * One of no length is a point.
 */
export const barEnd = (start: Date, end: Date) => (end > start ? new Date(end.getTime() - 1) : start);
