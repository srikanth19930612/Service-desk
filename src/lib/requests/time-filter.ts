// Phase 238: the request list's Time Filter as the reference now has it. It keeps the requests
// whose last activity (the reference's "last updated time") falls in a period, and each person's
// list keeps their choice until they change it. Phase 77's "Updated during" choices the reference
// no longer lists (today, yesterday, last 7 days, last month) are still read from older links and
// saved views, and the custom range stays ours, in the address only. Pure.
import { DateTime } from "luxon";
import { weekStartOf } from "@/lib/calendar-period";

/** The reference's choices, in its order. */
export const TIME_FILTERS = {
  last30: "Last 30 days",
  last_24_hours: "Last 24 hours",
  this_week: "This week",
  last_week: "Last week",
  last90: "Last 90 days",
  this_month: "This month",
  this_quarter: "This quarter",
  this_year: "This year",
  last_quarter: "Last quarter",
  last_year: "Last year",
  all: "All",
} as const;

/** Choices the menu does not list, still read from the address (Custom range has its own form). */
export const OLDER_TIME_FILTERS = {
  today: "Today",
  yesterday: "Yesterday",
  last7: "Last 7 days",
  last_month: "Last month",
  custom: "Custom range",
} as const;

export type SavedTimeFilter = keyof typeof TIME_FILTERS;
export type TimeFilterKey = SavedTimeFilter | keyof typeof OLDER_TIME_FILTERS;
/** The lists that keep a person's choice. */
export type TimeFilterList = "requests";

export const isTimeFilterKey = (v: unknown): v is TimeFilterKey => typeof v === "string" && (Object.hasOwn(TIME_FILTERS, v) || Object.hasOwn(OLDER_TIME_FILTERS, v));
/** What a person's list keeps: the menu's choices. A custom range stays in the address. */
export const isSavedTimeFilter = (v: unknown): v is SavedTimeFilter => typeof v === "string" && Object.hasOwn(TIME_FILTERS, v);

/** The words for a filter; a custom range shows its days. */
export function timeFilterLabel(key: TimeFilterKey, from = "", to = ""): string {
  if (key === "custom") return `${from || "…"} – ${to || "…"}`;
  return isSavedTimeFilter(key) ? TIME_FILTERS[key] : OLDER_TIME_FILTERS[key];
}

export type TimeFilter = { range: TimeFilterKey | ""; from: string; to: string };

/**
 * The span of last activity a filter keeps, from (included) to (excluded), in `zone`; null keeps
 * every request. "Last N days" runs from the start of the day N - 1 days ago to the end of today;
 * weeks start on `firstWeekday` (luxon numbering); months, quarters and years are whole ones.
 */
export function timeFilterSpan(f: TimeFilter, now: Date, zone: string, firstWeekday = 1): { gte?: Date; lt?: Date } | null {
  const at = DateTime.fromJSDate(now, { zone });
  const today = at.startOf("day");
  const tomorrow = today.plus({ days: 1 });
  const week = weekStartOf(today, firstWeekday);
  const month = today.startOf("month");
  const quarter = today.startOf("quarter");
  const year = today.startOf("year");
  const span = (a: DateTime, b: DateTime) => ({ gte: a.toJSDate(), lt: b.toJSDate() });
  switch (f.range) {
    case "last_24_hours":
      return { gte: at.minus({ hours: 24 }).toJSDate() };
    case "today":
      return span(today, tomorrow);
    case "yesterday":
      return span(today.minus({ days: 1 }), today);
    case "last7":
      return span(today.minus({ days: 6 }), tomorrow);
    case "last30":
      return span(today.minus({ days: 29 }), tomorrow);
    case "last90":
      return span(today.minus({ days: 89 }), tomorrow);
    case "this_week":
      return span(week, week.plus({ weeks: 1 }));
    case "last_week":
      return span(week.minus({ weeks: 1 }), week);
    case "this_month":
      return span(month, month.plus({ months: 1 }));
    case "last_month":
      return span(month.minus({ months: 1 }), month);
    case "this_quarter":
      return span(quarter, quarter.plus({ quarters: 1 }));
    case "last_quarter":
      return span(quarter.minus({ quarters: 1 }), quarter);
    case "this_year":
      return span(year, year.plus({ years: 1 }));
    case "last_year":
      return span(year.minus({ years: 1 }), year);
    case "custom": {
      const out: { gte?: Date; lt?: Date } = {};
      if (f.from) out.gte = DateTime.fromISO(f.from, { zone }).startOf("day").toJSDate();
      if (f.to) out.lt = DateTime.fromISO(f.to, { zone }).startOf("day").plus({ days: 1 }).toJSDate();
      return out.gte || out.lt ? out : null;
    }
    default:
      return null;
  }
}

/** A person's choice for a list: All when they made none, so nobody's list changes until they choose. */
export function savedTimeFilterOf(saved: unknown, list: TimeFilterList): SavedTimeFilter {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return "all";
  const v = (saved as Record<string, unknown>)[list];
  return isSavedTimeFilter(v) ? v : "all";
}

/** The stored choices with one list changed, dropping unknown values; All leaves the list out. */
export function withTimeFilter(saved: unknown, list: TimeFilterList, key: SavedTimeFilter): Partial<Record<TimeFilterList, SavedTimeFilter>> {
  const out: Partial<Record<TimeFilterList, SavedTimeFilter>> = {};
  if (saved && typeof saved === "object" && !Array.isArray(saved)) {
    for (const [k, v] of Object.entries(saved)) if (k === "requests" && isSavedTimeFilter(v) && v !== "all") out[k] = v;
  }
  if (key === "all") delete out[list];
  else out[list] = key;
  return out;
}

/**
 * The filter a list applies: the address's own when it names one (an older link, a saved view, a
 * custom range), else the person's choice. The trash, which has no Time Filter, keeps everything.
 */
export function effectiveTimeFilter(p: TimeFilter & { view: string }, saved: SavedTimeFilter): TimeFilter {
  if (p.range) return { range: p.range, from: p.from, to: p.to };
  return { range: p.view === "trash" ? "all" : saved, from: "", to: "" };
}
