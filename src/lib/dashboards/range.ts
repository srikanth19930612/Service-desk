// Phase 385: the period a dashboard's key numbers and analytics cover, and what it is compared
// with, read from the address (period, start, end, compare; not range, from or to, which the
// request list reads, so the dashboard's links never carry them). Pure, so the page and tests share it.
import { DateTime } from "luxon";
import { fixedPeriod, lastDays, type KpiPeriod } from "./kpis";

export const RANGES = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  "this-month": "This month",
  "last-month": "Last month",
  custom: "Custom dates",
} as const;
export type RangeKey = keyof typeof RANGES;

export const COMPARES = {
  previous: "The period before",
  year: "The same days last year",
  none: "No comparison",
} as const;
export type CompareKey = keyof typeof COMPARES;

/** The longest custom period: a year and a day (the numbers read every request in it). */
export const MAX_CUSTOM_DAYS = 366;

export type DashboardRange = {
  range: RangeKey;
  compare: CompareKey;
  /** yyyy-mm-dd, for the custom range's fields and links. */
  from: string;
  to: string;
  period: KpiPeriod;
  /** What the period is called ("Last 30 days", "1–12 Dec 2026"). */
  label: string;
  /** What it is compared with, for sentences ("the 30 days before"); null with no comparison. */
  compareName: string | null;
  /** The address parameters that give this range (none for the default). */
  params: Record<string, string>;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The range asked for, else the last 7 days against the 7 days before. A custom range needs both
 * days, from not after to, at most a year apart; the end is today at the latest.
 */
export function dashboardRange(sp: Record<string, unknown>, now: Date, zone: string): DashboardRange {
  const rawRange = typeof sp.period === "string" && Object.hasOwn(RANGES, sp.period) ? (sp.period as RangeKey) : "7d";
  const compare: CompareKey = typeof sp.compare === "string" && Object.hasOwn(COMPARES, sp.compare) ? (sp.compare as CompareKey) : "previous";
  const today = DateTime.fromJSDate(now, { zone });
  const day = (v: unknown) => (typeof v === "string" && DAY.test(v) && DateTime.fromISO(v, { zone }).isValid ? DateTime.fromISO(v, { zone }) : null);

  let range: RangeKey = rawRange;
  let period: KpiPeriod;
  let label: string = RANGES[range];
  let before = "the period before";
  const customFrom = day(sp.start);
  const customTo = day(sp.end);
  if (range === "custom" && !(customFrom && customTo && customFrom <= customTo && customTo.diff(customFrom, "days").days < MAX_CUSTOM_DAYS && customFrom <= today)) range = "7d";
  switch (range) {
    case "30d":
    case "90d": {
      const n = range === "30d" ? 30 : 90;
      period = lastDays(n, now, zone);
      before = `the ${n} days before`;
      label = RANGES[range];
      break;
    }
    case "this-month": {
      const from = today.startOf("month");
      // So far this month against the same days of last month.
      period = { ...fixedPeriod(from, today), previousFrom: from.minus({ months: 1 }), previousTo: today.minus({ months: 1 }) };
      before = "the same days last month";
      label = RANGES[range];
      break;
    }
    case "last-month": {
      const from = today.startOf("month").minus({ months: 1 });
      const to = today.startOf("month");
      period = { ...fixedPeriod(from, to), previousFrom: from.minus({ months: 1 }), previousTo: from };
      before = "the month before";
      label = `${RANGES[range]} (${from.toFormat("LLLL")})`;
      break;
    }
    case "custom": {
      const from = customFrom!.startOf("day");
      const end = customTo!.startOf("day").plus({ days: 1 });
      const to = end < today ? end : today;
      period = fixedPeriod(from, to);
      before = "the period before";
      label = from.hasSame(customTo!, "year") ? `${from.toFormat(from.hasSame(customTo!, "month") ? "d" : "d LLL")}–${customTo!.toFormat("d LLL yyyy")}` : `${from.toFormat("d LLL yyyy")}–${customTo!.toFormat("d LLL yyyy")}`;
      break;
    }
    default:
      period = lastDays(7, now, zone);
      before = "the 7 days before";
      label = RANGES["7d"];
  }
  if (compare === "year") {
    period = { ...period, previousFrom: period.from.minus({ years: 1 }), previousTo: period.to.minus({ years: 1 }) };
    before = "the same days last year";
  }
  const params: Record<string, string> = {
    ...(range !== "7d" ? { period: range } : {}),
    ...(range === "custom" ? { start: customFrom!.toISODate()!, end: customTo!.toISODate()! } : {}),
    ...(compare !== "previous" ? { compare } : {}),
  };
  return {
    range,
    compare,
    from: period.from.toISODate()!,
    to: (range === "custom" ? customTo! : period.to.minus({ milliseconds: 1 })).toISODate()!,
    period,
    label,
    compareName: compare === "none" ? null : before,
    params,
  };
}
