// Phase 405: the request list's created filter as days people type. The list keeps one value,
// a day "yyyy-mm-dd" or a span "yyyy-mm-dd..yyyy-mm-dd" with both ends (parseListParams), which its
// chip, saved views, the export and the dashboard pop-up all read. So a side left open is closed
// here instead of teaching each of them a new form: no first day starts at CREATED_FROM_DAY, no
// last day ends today. Pure.
import { DateTime } from "luxon";
import { appTimeZone } from "@/lib/time";

/** The first day an open "from" stands for: before any request this desk can hold. */
export const CREATED_FROM_DAY = "2000-01-01";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day written yyyy-mm-dd. */
export const isDay = (v: unknown): v is string => typeof v === "string" && DAY.test(v) && DateTime.fromISO(v).isValid;

/** Today in the desk's time zone, as the list counts days. */
export const appToday = (now = new Date()) => DateTime.fromJSDate(now, { zone: appTimeZone() }).toISODate() ?? "";

/** The day `days` after (or before) a day. */
export const shiftDay = (day: string, days: number) => DateTime.fromISO(day, { zone: "utc" }).plus({ days }).toISODate() ?? day;

/** A day, or a span when the two differ; "" when the first is after the last. */
export const daysValue = (first: string, last: string) => (first > last ? "" : first === last ? first : `${first}..${last}`);

/**
 * The list's `created` value for a From and a To day box. Both empty (or not days): "". One side
 * empty: open on that side (from the first day we count, or up to today; a From in the future is
 * that day alone). Days given the wrong way round are swapped.
 */
export function createdSpan(from: string, to: string, today: string): string {
  const a = isDay(from) ? from : "";
  const b = isDay(to) ? to : "";
  if (!a && !b) return "";
  if (a && b) return a <= b ? daysValue(a, b) : daysValue(b, a);
  if (a) return a <= today ? daysValue(a, today) : a;
  return b >= CREATED_FROM_DAY ? daysValue(CREATED_FROM_DAY, b) : b;
}

/**
 * What the two boxes show for a stored value: its days, with an open "from" left empty. Null when
 * the value is not a day or a span of days (nothing set, or a value of another kind), so the boxes
 * neither show it nor clear it.
 */
export function createdBoxes(created: string): { from: string; to: string } | null {
  const [a, b = a, ...rest] = created.split("..");
  if (rest.length || !isDay(a) || !isDay(b) || b < a) return null;
  return { from: a === CREATED_FROM_DAY && b !== a ? "" : a, to: b };
}

/**
 * The list's `created` value after the filter panel's two boxes were sent. Days in either box give
 * their span. Both left empty clear a value the boxes showed (a day or a span of days) and keep a
 * value of another kind, which the boxes never showed and so were not asked to remove.
 */
export function createdFromBoxes(current: string, from: unknown, to: unknown, today: string): string {
  const span = createdSpan(typeof from === "string" ? from : "", typeof to === "string" ? to : "", today);
  if (span) return span;
  return createdBoxes(current) ? "" : current;
}

/** The value in words, for a filter chip: "on 1 Dec 2026", "from … to …", "up to …". */
export function createdWords(created: string): string {
  const [a, b = a] = created.split("..");
  const say = (d: string) => DateTime.fromISO(d).toFormat("d LLL yyyy");
  if (a === b) return `on ${say(a)}`;
  return a === CREATED_FROM_DAY ? `up to ${say(b)}` : `from ${say(a)} to ${say(b)}`;
}
