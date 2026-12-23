// Phase 424: calendar-month periods for reports (customers are reported to month by month).
import { DateTime } from "luxon";

/** A calendar month in a time zone: from its first moment up to (not including) the first moment of the next. Pure. */
export function monthRange(which: "thisMonth" | "lastMonth", zone: string, now = new Date()): { since: Date; until: Date; label: string } {
  const start = DateTime.fromJSDate(now, { zone }).startOf("month").minus({ months: which === "lastMonth" ? 1 : 0 });
  return { since: start.toJSDate(), until: start.plus({ months: 1 }).toJSDate(), label: start.toFormat("LLLL yyyy") };
}

/** A month named as 2027-03, in a time zone; null when the text is not a month. Pure. */
export function namedMonth(text: string | null | undefined, zone: string): { since: Date; until: Date; label: string; key: string } | null {
  if (!text || !/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) return null;
  const start = DateTime.fromISO(`${text}-01`, { zone });
  if (!start.isValid) return null;
  return { since: start.toJSDate(), until: start.plus({ months: 1 }).toJSDate(), label: start.toFormat("LLLL yyyy"), key: text };
}