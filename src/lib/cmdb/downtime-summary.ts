// The Downtimes tab's period and its Downtime Summary (the reference's): which downtimes fall
// in the period, and how much of it the CI was down. Pure: the page and the tests share it.
import { DateTime } from "luxon";

export const DOWNTIME_PERIODS = [
  ["7d", "Last 7 days"],
  ["week", "Last week"],
  ["30d", "Last 30 days"],
  ["month", "Last month"],
  ["90d", "Last 90 days"],
  ["quarter", "Last quarter"],
  ["year", "Last year"],
  ["all", "All"],
  ["custom", "Custom range"],
] as const;
export type DowntimePeriod = (typeof DOWNTIME_PERIODS)[number][0];
export const DEFAULT_DOWNTIME_PERIOD: DowntimePeriod = "30d";
export const isDowntimePeriod = (v: unknown): v is DowntimePeriod => typeof v === "string" && DOWNTIME_PERIODS.some(([k]) => k === v);

/** A period's bounds; null is open (All, or a custom range with one end left out). */
export type Range = { from: Date | null; to: Date | null };
type Window = { scheduledStart: Date; scheduledEnd: Date; actualStart: Date | null; actualEnd: Date | null };

/**
 * The period's bounds in the zone. "Last N days" runs from the start of the day N-1 days ago
 * to now; last week, month, quarter and year are the previous whole ones (the week starting
 * on the instance's day, 1 = Monday … 7 = Sunday); a custom range is read as dates in the
 * zone, its end inclusive.
 */
export function periodRange(key: DowntimePeriod, now: Date, zone: string, opts: { weekStart?: number; from?: string | null; to?: string | null } = {}): Range {
  const t = DateTime.fromJSDate(now, { zone });
  const days = (n: number): Range => ({ from: t.minus({ days: n - 1 }).startOf("day").toJSDate(), to: now });
  switch (key) {
    case "7d":
      return days(7);
    case "30d":
      return days(30);
    case "90d":
      return days(90);
    case "week": {
      const weekStart = opts.weekStart ?? 1;
      const thisWeek = t.minus({ days: (t.weekday - weekStart + 7) % 7 }).startOf("day");
      return { from: thisWeek.minus({ weeks: 1 }).toJSDate(), to: thisWeek.toJSDate() };
    }
    case "month":
      return { from: t.startOf("month").minus({ months: 1 }).toJSDate(), to: t.startOf("month").toJSDate() };
    case "quarter":
      return { from: t.startOf("quarter").minus({ quarters: 1 }).toJSDate(), to: t.startOf("quarter").toJSDate() };
    case "year":
      return { from: t.startOf("year").minus({ years: 1 }).toJSDate(), to: t.startOf("year").toJSDate() };
    case "custom": {
      const day = (v: string | null | undefined) => (v && DateTime.fromISO(v, { zone }).isValid ? DateTime.fromISO(v, { zone }) : null);
      const from = day(opts.from);
      const to = day(opts.to);
      return { from: from ? from.startOf("day").toJSDate() : null, to: to ? to.plus({ days: 1 }).startOf("day").toJSDate() : null };
    }
    case "all":
      return { from: null, to: null };
  }
}

/** A downtime's window: the actual times once known (one not ended yet runs to now), else the planned ones. */
export function downtimeWindow(d: Window, now: Date): { from: Date; to: Date } {
  if (d.actualStart) return { from: d.actualStart, to: d.actualEnd ?? (now > d.actualStart ? now : d.actualStart) };
  return { from: d.scheduledStart, to: d.scheduledEnd };
}

/** Whether a downtime touches the period (a window that ends when the period starts does not). */
export function inPeriod(d: Window, range: Range, now: Date) {
  const w = downtimeWindow(d, now);
  return (range.to === null || w.from < range.to) && (range.from === null || w.to > range.from);
}

export type DowntimeSummary = { from: Date; to: Date; totalMinutes: number; downMinutes: number; upMinutes: number; downPercent: number; upPercent: number };

/**
 * How long the CI was down in the period: the union of its downtimes' windows clipped to the
 * period, against the period's length. An open start begins at the earliest window (or now);
 * an open end stops now, as does a period that runs on into the future.
 */
export function downtimeSummary(downtimes: Window[], range: Range, now: Date): DowntimeSummary {
  const windows = downtimes.map((d) => downtimeWindow(d, now));
  const earliest = windows.reduce<Date | null>((m, w) => (m === null || w.from < m ? w.from : m), null);
  const from = range.from ?? earliest ?? now;
  const to = range.to === null || range.to > now ? now : range.to;
  const totalMinutes = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));
  // Clip each window to the period, then merge the overlaps so a shared hour counts once.
  const clipped = windows
    .map((w) => ({ from: Math.max(w.from.getTime(), from.getTime()), to: Math.min(w.to.getTime(), to.getTime()) }))
    .filter((w) => w.to > w.from)
    .sort((a, b) => a.from - b.from);
  let downMs = 0;
  let cursor = -Infinity;
  for (const w of clipped) {
    const start = Math.max(w.from, cursor);
    if (w.to > start) downMs += w.to - start;
    cursor = Math.max(cursor, w.to);
  }
  const downMinutes = Math.min(totalMinutes, Math.round(downMs / 60_000));
  const upMinutes = totalMinutes - downMinutes;
  const pct = (n: number) => (totalMinutes ? Math.round((n / totalMinutes) * 1000) / 10 : 0);
  return { from, to, totalMinutes, downMinutes, upMinutes, downPercent: pct(downMinutes), upPercent: pct(upMinutes) };
}
