// The Helpdesk dashboard's key numbers: requests received and resolved, the open backlog, the
// overdue ones, the share resolved within target and the median time to resolve, each for the
// period shown, against the period before it, with a value per day (or week) for the sparkline.
// Pure: the page loads the rows (within the viewer's scope) and this file does the arithmetic,
// so the tests can check it without a database.
import { DateTime } from "luxon";

/** One request, reduced to the dates the numbers need. `doneAt`: resolved, closed or cancelled. */
export type KpiRow = { createdAt: Date; doneAt: Date | null; dueAt: Date | null };

export type KpiKey = "received" | "resolved" | "backlog" | "overdue" | "sla-met" | "resolution-time";
/** Whether a rise is good news, bad news, or neither (more requests in is not a judgement). */
export type Better = "up" | "down" | "neutral";
export type KpiUnit = "count" | "percent" | "hours";

export type Kpi = {
  key: KpiKey;
  label: string;
  unit: KpiUnit;
  better: Better;
  /** The value for the period shown; null when there is nothing to measure (no resolved request). */
  value: number | null;
  /** The value for the period before, measured the same way. */
  previous: number | null;
  /** One value per bucket of the period, oldest first; null where there is nothing to measure. */
  spark: (number | null)[];
};

/** The period shown and the one it is compared with, both in the desk's time zone. */
export type KpiPeriod = {
  from: DateTime;
  to: DateTime;
  previousFrom: DateTime;
  previousTo: DateTime;
  /** Where each sparkline bucket starts; the last one ends at `to`. */
  buckets: DateTime[];
  /** "day" up to 31 days, else "week". */
  bucket: "day" | "week";
};

/**
 * The last `days` days up to now (today counts as the last day, so far), and the same stretch of
 * time just before it: [from − days, now − days). Comparing like with like: today's morning
 * against the morning a period ago, not against a whole day.
 */
export function lastDays(days: number, now: Date, zone: string): KpiPeriod {
  const end = DateTime.fromJSDate(now, { zone });
  const from = end.startOf("day").minus({ days: days - 1 });
  return withBuckets(from, end, from.minus({ days }), end.minus({ days }));
}

/** A fixed stretch (a calendar month, a chosen range) against the same length just before it. */
export function fixedPeriod(from: DateTime, to: DateTime): KpiPeriod {
  const length = to.diff(from);
  return withBuckets(from, to, from.minus(length), from);
}

function withBuckets(from: DateTime, to: DateTime, previousFrom: DateTime, previousTo: DateTime): KpiPeriod {
  const days = Math.ceil(to.diff(from, "days").days);
  const bucket = days > 31 ? "week" : "day";
  const buckets: DateTime[] = [];
  for (let d = from; d < to; d = d.plus(bucket === "day" ? { days: 1 } : { weeks: 1 })) buckets.push(d);
  return { from, to, previousFrom, previousTo, buckets, bucket };
}

const HOUR = 3_600_000;
const t = (d: DateTime) => d.toMillis();
const inWindow = (d: Date | null, from: number, to: number) => d !== null && d.getTime() >= from && d.getTime() < to;
/** Open at instant `at`: raised before it and not finished by then. */
const openAt = (r: KpiRow, at: number) => r.createdAt.getTime() < at && (r.doneAt === null || r.doneAt.getTime() >= at);

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Each number for one window [from, to); `at` is the instant snapshot numbers are read at. */
function measure(rows: KpiRow[], from: number, to: number, at: number): Record<KpiKey, number | null> {
  const resolved = rows.filter((r) => inWindow(r.doneAt, from, to));
  const timed = resolved.filter((r) => r.dueAt !== null);
  const met = timed.filter((r) => r.doneAt!.getTime() <= r.dueAt!.getTime()).length;
  const open = rows.filter((r) => openAt(r, at));
  return {
    received: rows.filter((r) => inWindow(r.createdAt, from, to)).length,
    resolved: resolved.length,
    backlog: open.length,
    overdue: open.filter((r) => r.dueAt !== null && r.dueAt.getTime() < at).length,
    "sla-met": timed.length ? Math.round((met / timed.length) * 1000) / 10 : null,
    "resolution-time": (() => {
      const m = median(resolved.map((r) => (r.doneAt!.getTime() - r.createdAt.getTime()) / HOUR));
      return m === null ? null : Math.round(m * 10) / 10;
    })(),
  };
}

const DEFS: { key: KpiKey; label: string; unit: KpiUnit; better: Better }[] = [
  { key: "received", label: "Received", unit: "count", better: "neutral" },
  { key: "resolved", label: "Resolved", unit: "count", better: "up" },
  { key: "backlog", label: "Open backlog", unit: "count", better: "down" },
  { key: "overdue", label: "Overdue", unit: "count", better: "down" },
  { key: "sla-met", label: "Within target", unit: "percent", better: "up" },
  { key: "resolution-time", label: "Time to resolve", unit: "hours", better: "down" },
];

/**
 * The six key numbers. `now` caps snapshot readings, so today's bucket reads the backlog as it is
 * now, not at midnight. `current` (optional) replaces the backlog and overdue values read now with
 * counts the caller made with the request list's own rules, so a number and the list it opens agree;
 * the sparkline's last point follows.
 */
export function kpis(rows: KpiRow[], period: KpiPeriod, now: Date, current: Partial<Record<"backlog" | "overdue", number>> = {}): Kpi[] {
  const nowMs = now.getTime();
  const cur = measure(rows, t(period.from), t(period.to), Math.min(t(period.to), nowMs));
  const prev = measure(rows, t(period.previousFrom), t(period.previousTo), Math.min(t(period.previousTo), nowMs));
  const ends = period.buckets.map((b, i) => (i + 1 < period.buckets.length ? t(period.buckets[i + 1]) : t(period.to)));
  const perBucket = period.buckets.map((b, i) => measure(rows, t(b), ends[i], Math.min(ends[i], nowMs)));
  return DEFS.map((def) => {
    const spark = perBucket.map((m) => m[def.key]);
    let value = cur[def.key];
    if ((def.key === "backlog" || def.key === "overdue") && current[def.key] !== undefined) {
      value = current[def.key]!;
      if (spark.length && t(period.to) >= nowMs) spark[spark.length - 1] = value;
    }
    return { ...def, value, previous: prev[def.key], spark };
  });
}

/** How a number moved: the change, its direction, and whether that is good news. */
export type KpiDelta = { text: string; direction: "up" | "down" | "flat"; tone: "good" | "bad" | "neutral"; spoken: string };

export function deltaOf(kpi: Pick<Kpi, "value" | "previous" | "unit" | "better">, periodName = "the period before"): KpiDelta | null {
  const { value, previous } = kpi;
  if (value === null || previous === null) return null;
  const diff = value - previous;
  const direction = Math.abs(diff) < 1e-9 ? "flat" : diff > 0 ? "up" : "down";
  const tone = direction === "flat" || kpi.better === "neutral" ? "neutral" : (direction === "up") === (kpi.better === "up") ? "good" : "bad";
  let text: string;
  if (kpi.unit === "percent") {
    const pts = Math.round(Math.abs(diff) * 10) / 10;
    text = direction === "flat" ? "No change" : `${pts} pts`;
  } else if (previous === 0) {
    text = direction === "flat" ? "No change" : `+${formatNumber(Math.abs(diff), kpi.unit)}`;
  } else {
    const pct = Math.round((Math.abs(diff) / previous) * 100);
    text = direction === "flat" || pct === 0 ? "No change" : `${pct}%`;
  }
  const word = direction === "up" ? "up" : direction === "down" ? "down" : "unchanged";
  const spoken = direction === "flat" || text === "No change" ? `unchanged from ${periodName}` : `${word} ${text.replace(/^\+/, "").replace("pts", "points")} on ${periodName}`;
  return { text, direction: text === "No change" ? "flat" : direction, tone: text === "No change" ? "neutral" : tone, spoken };
}

/** A number as people read it: 1,284 or 12.9K; percentages with one decimal; hours as h or d. */
export function formatNumber(value: number | null, unit: KpiUnit): string {
  if (value === null) return "–";
  if (unit === "percent") return `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
  if (unit === "hours") {
    if (value < 1) return `${Math.round(value * 60)} min`;
    if (value < 48) return `${Number.isInteger(value) ? value : value.toFixed(1)} h`;
    return `${(value / 24).toFixed(1)} d`;
  }
  if (Math.abs(value) >= 10_000) return `${(value / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return value.toLocaleString("en-GB");
}
