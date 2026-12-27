import { currentDateTimeFormat, DATE_ONLY_FORMATS, type DateTimeFormat, isDateTimeFormat, isTimeZone, personalTimeZone, TIME_ONLY_FORMATS } from "@/lib/date-format";
import { formatReportDate } from "@/lib/reports/format";
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** 540 -> "09:00" */
export function formatMinutes(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Formats a duration in minutes as "1d 2h 5m" (omitting zero parts). */
export function formatDuration(totalMinutes: number) {
  const sign = totalMinutes < 0 ? "-" : "";
  let m = Math.abs(Math.round(totalMinutes));
  const d = Math.floor(m / 1440);
  m -= d * 1440;
  const h = Math.floor(m / 60);
  m -= h * 60;
  const parts = [d ? `${d}d` : "", h ? `${h}h` : "", m || (!d && !h) ? `${m}m` : ""].filter(Boolean);
  return sign + parts.join(" ");
}

/** Phase 509: the standard format. The language data writes "Sept" where the lists, charts and mails have "Sep". */
const standard = (date: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", options).format(date).replace("Sept", "Sep");

/**
 * A date and time in the organisation's format (Instance settings), in the given zone; `pattern`
 * uses another format instead (a person's own, for a mail sent to them alone).
 */
export function formatDateTime(date: Date | null | undefined, timeZone = viewerTimeZone(), pattern: DateTimeFormat = currentDateTimeFormat()) {
  if (!date) return "—";
  if (pattern !== "default") return formatReportDate(date, pattern, timeZone);
  return standard(date, { dateStyle: "medium", timeStyle: "short", timeZone });
}

/** Phase 241: a day without its time, in the same format as formatDateTime ("18 Nov 2026" on the default). */
export function formatDate(date: Date | null | undefined, timeZone = viewerTimeZone(), pattern: DateTimeFormat = currentDateTimeFormat()) {
  if (!date) return "—";
  if (pattern !== "default") return formatReportDate(date, DATE_ONLY_FORMATS[pattern], timeZone);
  return standard(date, { dateStyle: "medium", timeZone });
}

/** Phase 243: a time without its day, in the same format as formatDateTime ("9:12 am" on the default). */
export function formatTime(date: Date | null | undefined, timeZone = viewerTimeZone(), pattern: DateTimeFormat = currentDateTimeFormat()) {
  if (!date) return "—";
  if (pattern !== "default") return formatReportDate(date, TIME_ONLY_FORMATS[pattern], timeZone);
  return new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone }).format(date);
}

/**
 * A date and time as one person reads it: their own format (My account) when they chose one,
 * else the organisation's. For mails and notices sent to that person; a mail to several people
 * goes out once per format and zone among them (see mail/personal.ts).
 */
export function formatDateTimeFor(person: { dateTimeFormat?: string | null; timeZone?: string | null } | null | undefined, date: Date | null | undefined, timeZone?: string) {
  const own = person?.dateTimeFormat;
  const zone = timeZone ?? (isTimeZone(person?.timeZone) ? person!.timeZone! : viewerTimeZone());
  return formatDateTime(date, zone, isDateTimeFormat(own) ? own : currentDateTimeFormat());
}

/** Phase 335: a day as one person reads it, as formatDateTimeFor does a date and time. */
export function formatDateFor(person: { dateTimeFormat?: string | null; timeZone?: string | null } | null | undefined, date: Date | null | undefined, timeZone?: string) {
  const own = person?.dateTimeFormat;
  const zone = timeZone ?? (isTimeZone(person?.timeZone) ? person!.timeZone! : viewerTimeZone());
  return formatDate(date, zone, isDateTimeFormat(own) ? own : currentDateTimeFormat());
}

/** A format as a picker shows it: the given moment in that pattern. */
export function dateTimeFormatExample(pattern: DateTimeFormat, date: Date, timeZone = viewerTimeZone()) {
  if (pattern === "default") return `Standard: ${standard(date, { dateStyle: "medium", timeStyle: "short", timeZone })}`;
  return formatReportDate(date, pattern, timeZone);
}

/** A Date `days` days before now. */
export function daysAgo(days: number) {
  return new Date(Date.now() - days * 86_400_000);
}

/**
 * The organisation's working time zone: APP_TIME_ZONE, else the server's TZ, else India. Sites
 * carry their own zones; this is the default where no site applies. Date-and-time form fields
 * are shown and read in this zone (see local-time.ts).
 */
export function appTimeZone() {
  return process.env.APP_TIME_ZONE || process.env.TZ || "Asia/Kolkata";
}

/** Phase 507: the day it is now in that zone, as "2026-12-27" (for file names and day boxes; the server's clock is still on yesterday until 5:30 am in India). */
export const todayIso = (timeZone = appTimeZone(), now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

/**
 * The zone the signed-in person reads and types dates in: their own (My account) on their
 * pages, else the organisation's. Business logic (working days, week starts, schedules) keeps
 * the organisation's or a site's zone.
 */
export function viewerTimeZone() {
  return personalTimeZone() ?? appTimeZone();
}

/** The zone a person types dates in: their own (My account) when valid, else the organisation's. For server actions, which pass it. */
export const zoneOf = (person: { timeZone?: string | null } | null | undefined) => (isTimeZone(person?.timeZone) ? person!.timeZone! : appTimeZone());
