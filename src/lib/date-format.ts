// The organisation's date and time format (Setup > Instance settings): the reference's list of
// patterns, in its symbols (see reports/format.ts). formatDateTime is synchronous and used all
// over, so the chosen pattern is held here, per process, and brought up to date by
// refreshDateTimeFormat (instance.ts) on each page and worker run. A person's own format
// (My account) applies to their pages. No database access here.

import { cache } from "react";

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

/**
 * Phase 241: the date part of each format, for a day on its own (a conversation's day pills).
 * "default" has none: the desk's usual date ("18 Nov 2026") comes from formatDate.
 */
export const DATE_ONLY_FORMATS: Record<Exclude<DateTimeFormat, "default">, string> = {
  "MMM dd, yyyy hh:mm a": "MMM dd, yyyy",
  "EEE, dd MMM yyyy HH:mm:ss": "EEE, dd MMM yyyy",
  "yy-MM-dd HH:mm:ss": "yy-MM-dd",
  "HH:mm:ss, yyyy.MM.dd": "yyyy.MM.dd",
  "HH:mm:ss, yyyy.MMM.dd": "yyyy.MMM.dd",
  "EEE, MMM dd HH:mm:ss z yyyy": "EEE, MMM dd yyyy",
  "MM-dd-yyyy HH:mm:ss": "MM-dd-yyyy",
  "dd-MM-yyyy HH:mm:ss": "dd-MM-yyyy",
  "yyyy-MM-dd HH:mm:ss": "yyyy-MM-dd",
  "dd/MM/yyyy HH:mm": "dd/MM/yyyy",
  "MM/dd/yyyy hh:mm a": "MM/dd/yyyy",
};

/** Phase 243: the time part of each format, for a time under its day (a request's History). */
export const TIME_ONLY_FORMATS: Record<Exclude<DateTimeFormat, "default">, string> = {
  "MMM dd, yyyy hh:mm a": "hh:mm a",
  "EEE, dd MMM yyyy HH:mm:ss": "HH:mm:ss",
  "yy-MM-dd HH:mm:ss": "HH:mm:ss",
  "HH:mm:ss, yyyy.MM.dd": "HH:mm:ss",
  "HH:mm:ss, yyyy.MMM.dd": "HH:mm:ss",
  "EEE, MMM dd HH:mm:ss z yyyy": "HH:mm:ss z",
  "MM-dd-yyyy HH:mm:ss": "HH:mm:ss",
  "dd-MM-yyyy HH:mm:ss": "HH:mm:ss",
  "yyyy-MM-dd HH:mm:ss": "HH:mm:ss",
  "dd/MM/yyyy HH:mm": "HH:mm",
  "MM/dd/yyyy hh:mm a": "hh:mm a",
};

let current: DateTimeFormat = "default";

/**
 * The signed-in person's own format and time zone, for this request only (React's per-request
 * cache; set when the session is read). Outside a page render (the worker, mails) it is always
 * empty, and in a server action it may be, so actions pass the zone they parse with.
 */
const personal = cache((): { pattern: DateTimeFormat | null; zone: string | null } => ({ pattern: null, zone: null }));

/** The signed-in person's own time zone for the rest of this request (null: the organisation's). */
export function setPersonalTimeZone(zone: unknown) {
  personal().zone = isTimeZone(zone) ? zone : null;
}

/** The person's own zone on their pages, else null. */
export const personalTimeZone = () => personal().zone;

/** A zone the runtime knows ("UTC" included). */
export function isTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The pattern formatDateTime uses now: the person's own on their pages, else this process's. */
export const currentDateTimeFormat = () => personal().pattern ?? current;

/** The signed-in person's format for the rest of this request (null: the organisation's). */
export function setPersonalDateTimeFormat(pattern: unknown) {
  personal().pattern = isDateTimeFormat(pattern) ? pattern : null;
}

/** Sets this process's pattern (after loading or saving the setting). */
export function setDateTimeFormat(pattern: unknown) {
  current = isDateTimeFormat(pattern) ? pattern : "default";
}
