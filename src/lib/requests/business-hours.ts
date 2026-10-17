// Business-time arithmetic for SLA due dates. Pure functions: no database access.
import { DateTime } from "luxon";

export type BusinessCalendar = {
  timeZone: string;
  is24x7: boolean;
  /** weekday: 0 = Sunday ... 6 = Saturday; minutes from local midnight. */
  days: { weekday: number; isWorkingDay: boolean; startMinute: number; endMinute: number }[];
  /** ISO dates (YYYY-MM-DD) in the calendar's time zone. Recurring ones repeat every year. */
  holidays: { date: string; recurring: boolean }[];
};

export type ClockOptions = {
  /** Count every minute (24 x 7), ignoring hours, weekends and holidays. */
  ignoreOperationalHours?: boolean;
  /** Treat holidays as normal working days. */
  includeHolidays?: boolean;
};

const MAX_DAYS = 3660; // ten years: guards against calendars with no working time

/** Working window for one local day, or null when the day is not worked. */
function windowFor(day: DateTime, cal: BusinessCalendar, opts: ClockOptions): { start: DateTime; end: DateTime } | null {
  const startOfDay = day.startOf("day");
  if (cal.is24x7) return { start: startOfDay, end: startOfDay.plus({ days: 1 }) };
  const weekday = day.weekday % 7; // luxon: 1 = Monday ... 7 = Sunday
  const config = cal.days.find((d) => d.weekday === weekday);
  if (!config || !config.isWorkingDay || config.endMinute <= config.startMinute) return null;
  if (!opts.includeHolidays) {
    const iso = startOfDay.toISODate()!;
    const md = iso.slice(5);
    if (cal.holidays.some((h) => h.date === iso || (h.recurring && h.date.slice(5) === md))) return null;
  }
  return {
    start: startOfDay.plus({ minutes: config.startMinute }),
    end: startOfDay.plus({ minutes: config.endMinute }),
  };
}

function hasWorkingTime(cal: BusinessCalendar) {
  return cal.is24x7 || cal.days.some((d) => d.isWorkingDay && d.endMinute > d.startMinute);
}

/** Adds `minutes` of business time to `start`. */
export function addBusinessMinutes(start: Date, minutes: number, cal: BusinessCalendar, opts: ClockOptions = {}): Date {
  if (minutes <= 0) return start;
  if (opts.ignoreOperationalHours || !hasWorkingTime(cal)) return new Date(start.getTime() + minutes * 60_000);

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
  if (opts.ignoreOperationalHours || !hasWorkingTime(cal)) return Math.round((to.getTime() - from.getTime()) / 60_000);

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
  if (opts.ignoreOperationalHours) return true;
  const t = DateTime.fromJSDate(at, { zone: cal.timeZone });
  const w = windowFor(t, cal, opts);
  return Boolean(w && t >= w.start && t < w.end);
}
