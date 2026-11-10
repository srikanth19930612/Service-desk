// Business-time arithmetic for SLA due dates. Pure functions: no database access.
import { DateTime } from "luxon";

export type BusinessCalendar = {
  timeZone: string;
  is24x7: boolean;
  /** weekday: 0 = Sunday ... 6 = Saturday; minutes from local midnight. */
  days: { weekday: number; isWorkingDay: boolean; startMinute: number; endMinute: number }[];
  /** ISO dates (YYYY-MM-DD) in the calendar's time zone. Recurring ones repeat every year. */
  holidays: { date: string; recurring: boolean }[];
  /** Special hours on given dates (YYYY-MM-DD), replacing that weekday's hours. */
  exceptions?: { date: string; isWorkingDay: boolean; startMinute: number; endMinute: number }[];
};

export type ClockOptions = {
  /**
   * Count every hour of the day, ignoring operational hours. Weekends and holidays still
   * stop the clock when `includeWeekends` / `includeHolidays` are explicitly false; left
   * out, they count too (around the clock).
   */
  ignoreOperationalHours?: boolean;
  /** Treat holidays as working days. */
  includeHolidays?: boolean;
  /** With ignoreOperationalHours: count non-working weekdays (weekends) too. */
  includeWeekends?: boolean;
};

const MAX_DAYS = 3660; // ten years: guards against calendars with no working time

/** Working window for one local day, or null when the day is not worked. */
function windowFor(day: DateTime, cal: BusinessCalendar, opts: ClockOptions): { start: DateTime; end: DateTime } | null {
  const startOfDay = day.startOf("day");
  const wholeDay = { start: startOfDay, end: startOfDay.plus({ days: 1 }) };
  if (cal.is24x7) return wholeDay;
  const iso = startOfDay.toISODate()!;
  const md = iso.slice(5);
  const isHoliday = () => cal.holidays.some((h) => h.date === iso || (h.recurring && h.date.slice(5) === md));
  const weekday = day.weekday % 7; // luxon: 1 = Monday ... 7 = Sunday
  const special = cal.exceptions?.find((e) => e.date === iso);
  const config = special ?? cal.days.find((d) => d.weekday === weekday);
  if (opts.ignoreOperationalHours) {
    // Every hour counts; weekends and holidays only when asked to skip them.
    if (opts.includeWeekends === false && !(config?.isWorkingDay ?? false)) return null;
    if (opts.includeHolidays === false && isHoliday()) return null;
    return wholeDay;
  }
  if (!config || !config.isWorkingDay || config.endMinute <= config.startMinute) return null;
  if (!opts.includeHolidays && isHoliday()) return null;
  return {
    start: startOfDay.plus({ minutes: config.startMinute }),
    end: startOfDay.plus({ minutes: config.endMinute }),
  };
}

function hasWorkingTime(cal: BusinessCalendar) {
  return cal.is24x7 || cal.days.some((d) => d.isWorkingDay && d.endMinute > d.startMinute);
}

/** True when every minute counts, so plain clock arithmetic is enough. */
const aroundTheClock = (cal: BusinessCalendar, opts: ClockOptions) =>
  cal.is24x7 || (opts.ignoreOperationalHours && opts.includeWeekends !== false && opts.includeHolidays !== false) || (!opts.ignoreOperationalHours && !hasWorkingTime(cal));

/** Adds `minutes` of business time to `start`. */
export function addBusinessMinutes(start: Date, minutes: number, cal: BusinessCalendar, opts: ClockOptions = {}): Date {
  if (minutes <= 0) return start;
  if (aroundTheClock(cal, opts)) return new Date(start.getTime() + minutes * 60_000);

  let cursor: DateTime = DateTime.fromJSDate(start, { zone: cal.timeZone });
  let remaining = minutes;
  for (let i = 0; i < MAX_DAYS; i++) {
    const w = windowFor(cursor, cal, opts);
    if (w) {
      if (cursor < w.start) cursor = w.start;
      if (cursor < w.end) {
        const available = w.end.diff(cursor, "minutes").minutes;
        if (remaining <= available) return cursor.plus({ minutes: remaining }).toJSDate();
        remaining -= available;
      }
    }
    cursor = cursor.startOf("day").plus({ days: 1 });
  }
  return new Date(start.getTime() + minutes * 60_000);
}

/** Business minutes between `from` and `to` (0 when `to` is not after `from`). */
export function businessMinutesBetween(from: Date, to: Date, cal: BusinessCalendar, opts: ClockOptions = {}): number {
  if (to <= from) return 0;
  if (aroundTheClock(cal, opts)) return Math.round((to.getTime() - from.getTime()) / 60_000);

  const end = DateTime.fromJSDate(to, { zone: cal.timeZone });
  let cursor: DateTime = DateTime.fromJSDate(from, { zone: cal.timeZone });
  let total = 0;
  for (let i = 0; i < MAX_DAYS && cursor < end; i++) {
    const w = windowFor(cursor, cal, opts);
    if (w) {
      const s = cursor > w.start ? cursor : w.start;
      const e = end < w.end ? end : w.end;
      if (e > s) total += e.diff(s, "minutes").minutes;
    }
    cursor = cursor.startOf("day").plus({ days: 1 });
  }
  return Math.round(total);
}

/** True when `at` falls inside working hours. */
export function isWithinBusinessHours(at: Date, cal: BusinessCalendar, opts: ClockOptions = {}): boolean {
  if (aroundTheClock(cal, opts)) return true;
  const t = DateTime.fromJSDate(at, { zone: cal.timeZone });
  const w = windowFor(t, cal, opts);
  return Boolean(w && t >= w.start && t < w.end);
}
