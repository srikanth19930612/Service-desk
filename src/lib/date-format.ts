// The organisation's date and time format (Setup > Instance settings): the reference's list of
// patterns, in its symbols (see reports/format.ts). formatDateTime is synchronous and used all
// over, so the chosen pattern is held here, per process, and brought up to date by
// refreshDateTimeFormat (instance.ts) on each page and worker run. No database access here.

/** "default" keeps the desk's usual form ("25 Oct 2026, 11:38 am"). */
export const DATE_TIME_FORMATS = [
  "default",
  "MMM dd, yyyy hh:mm a",
  "EEE, dd MMM yyyy HH:mm:ss",
  "yy-MM-dd HH:mm:ss",
  "HH:mm:ss, yyyy.MM.dd",
  "HH:mm:ss, yyyy.MMM.dd",
  "EEE, MMM dd HH:mm:ss z yyyy",
  "MM-dd-yyyy HH:mm:ss",
  "dd-MM-yyyy HH:mm:ss",
  "yyyy-MM-dd HH:mm:ss",
  "dd/MM/yyyy HH:mm",
  "MM/dd/yyyy hh:mm a",
] as const;
export type DateTimeFormat = (typeof DATE_TIME_FORMATS)[number];

export const isDateTimeFormat = (v: unknown): v is DateTimeFormat => typeof v === "string" && (DATE_TIME_FORMATS as readonly string[]).includes(v);

let current: DateTimeFormat = "default";

/** The pattern formatDateTime uses now in this process. */
export const currentDateTimeFormat = () => current;

/** Sets this process's pattern (after loading or saving the setting). */
export function setDateTimeFormat(pattern: unknown) {
  current = isDateTimeFormat(pattern) ? pattern : "default";
}
