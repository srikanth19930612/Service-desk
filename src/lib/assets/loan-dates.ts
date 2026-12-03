// Phase 335: a loan is due back by the end of a day. The Lend and Extend forms pick that day in a
// date box, which carries no zone. It was read as 23:59 in the zone the server process runs in, so
// on a server in UTC a loan due on the 14th, lent from India, came due at 05:29 on the 15th there
// and showed the 15th. The day is now read in the zone of the person picking it (their own, else
// the desk's), as the date-and-time fields are (local-time.ts), and the boxes draw it the same way.
import { DateTime } from "luxon";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The end of `day` (yyyy-mm-dd) in `zone`, 23:59: when a loan picked for that day is due. Null when it is no day. */
export function loanDueAt(day: string, zone: string): Date | null {
  if (!DAY.test(day)) return null;
  const at = DateTime.fromISO(`${day}T23:59`, { zone });
  return at.isValid && at.toISODate() === day ? at.toJSDate() : null;
}

/** The day (yyyy-mm-dd) a moment falls on in `zone`: what a date box shows for it. */
export function dayIn(at: Date, zone: string): string {
  return DateTime.fromJSDate(at, { zone }).toISODate()!;
}

/** The day `n` days after `day` (yyyy-mm-dd), by the calendar. */
export function daysAfter(day: string, n: number): string {
  return DateTime.fromISO(day, { zone: "UTC" }).plus({ days: n }).toISODate()!;
}
