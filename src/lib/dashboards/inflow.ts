// Phase 406: the Helpdesk dashboard's request inflow: requests received in the last 24 hours, the
// last 7 days and the last 30 days, side by side. Pure (no database): the widget and the request
// list's "created" filter share what is here, so each number opens the requests it counts.
import { lastDays, type KpiPeriod } from "./kpis";

/**
 * The request list's `created` value for the rolling day. Every other value of `created` is a day
 * or a span of days; `completed` and `due` read days only.
 */
export const CREATED_LAST_24_HOURS = "last_24_hours";

const DAY_MS = 24 * 3_600_000;

/**
 * Raised in the 24 hours up to `now`: the condition on the moment a request was created. The
 * widget and the list both build it here, each from the clock it was handed.
 */
export const last24Hours = (now: Date): { gte: Date } => ({ gte: new Date(now.getTime() - DAY_MS) });

export type InflowWindow = {
  key: "24h" | "7d" | "30d";
  /** What the number counts, in words: also the name of its link. */
  label: string;
  /** The condition on the moment a request was created. */
  createdAt: { gte: Date; lt?: Date };
  /** The days the window covers, as Key numbers reads them; null for the rolling 24 hours. */
  period: KpiPeriod | null;
};

/**
 * The three windows at `now`. The 7 and 30 days are the Key numbers' own (`lastDays`: today counts
 * as the last day, so far), so the figures equal Key numbers' "Received" for those periods. The 24
 * hours roll with the clock and are not a day of the calendar.
 */
export function inflowWindows(now: Date, zone: string): InflowWindow[] {
  const days = (n: 7 | 30): InflowWindow => {
    const period = lastDays(n, now, zone);
    return { key: `${n}d`, label: `Received in the last ${n} days`, createdAt: { gte: period.from.toJSDate(), lt: period.to.toJSDate() }, period };
  };
  return [{ key: "24h", label: "Received in the last 24 hours", createdAt: last24Hours(now), period: null }, days(7), days(30)];
}
