import { currentDateTimeFormat, type DateTimeFormat } from "@/lib/date-format";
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

/** A date and time in the organisation's format (Instance settings), in the given zone. */
export function formatDateTime(date: Date | null | undefined, timeZone = appTimeZone()) {
  if (!date) return "—";
  const pattern = currentDateTimeFormat();
  if (pattern !== "default") return formatReportDate(date, pattern, timeZone);
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone }).format(date);
}

/** A format as a picker shows it: the given moment in that pattern. */
export function dateTimeFormatExample(pattern: DateTimeFormat, date: Date, timeZone = appTimeZone()) {
  if (pattern === "default") return `Standard: ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone }).format(date)}`;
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
