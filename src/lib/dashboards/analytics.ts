// Phase 384: the arithmetic behind the Helpdesk analytics widgets: the forecast of incoming
// requests, the heatmap of when requests miss their target, the backlog by age and the workload
// per technician. Pure: the widgets load the rows within the viewer's scope and pass them here.
import { DateTime } from "luxon";
import { countByDay } from "./days";

// ---------------------------------------------------------------- Forecast

/** Weeks of history the forecast averages. */
export const FORECAST_WEEKS = 4;

export type ForecastDay = { day: DateTime; expected: number; low: number; high: number };

/**
 * The next `days` days' incoming requests: for each, the average of the same weekday over the
 * last 4 weeks, with the lowest and highest of those four as its range. `history` holds one count
 * per day for the 28 days up to and including yesterday, oldest first; today is not used, as it is
 * not over. A plain, explainable method; the widget names it.
 */
export function forecastWeekdays(history: number[], firstDay: DateTime, days = 7): ForecastDay[] {
  if (history.length !== FORECAST_WEEKS * 7) throw new Error(`Forecast needs ${FORECAST_WEEKS * 7} days of history.`);
  return Array.from({ length: days }, (_, i) => {
    const day = firstDay.plus({ days: i });
    // History starts 28 days (4 whole weeks) before the first forecast day, so the same weekday
    // as forecast day i sits at i, i + 7, i + 14 and i + 21.
    const offset = i % 7;
    const same = Array.from({ length: FORECAST_WEEKS }, (_, w) => history[offset + w * 7]);
    const expected = Math.round((same.reduce((a, v) => a + v, 0) / same.length) * 10) / 10;
    return { day, expected, low: Math.min(...same), high: Math.max(...same) };
  });
}

/** Counts per day for `days` days starting at `from` (in its zone), from the dates given. */
export function dailyCounts(dates: Date[], from: DateTime, days: number): number[] {
  const start = from.startOf("day");
  return countByDay(
    dates,
    Array.from({ length: days }, (_, i) => start.plus({ days: i })),
  );
}

// ---------------------------------------------------------------- Heatmap

/** Weekdays Monday first (luxon's 1–7), as the rows of the heatmap. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export type HeatCell = { weekday: number; hour: number; raised: number; missed: number };

/**
 * Requests raised in each weekday and hour (in the desk's zone), and how many of them missed their
 * resolution target: finished after it, or still open past it at `now`. Requests without a target
 * count as raised but cannot miss.
 */
export function heatmapCells(rows: { createdAt: Date; doneAt: Date | null; dueAt: Date | null }[], zone: string, now: Date): HeatCell[] {
  const cells: HeatCell[] = [];
  for (const weekday of WEEKDAYS) for (let hour = 0; hour < 24; hour++) cells.push({ weekday, hour, raised: 0, missed: 0 });
  for (const r of rows) {
    const at = DateTime.fromJSDate(r.createdAt, { zone });
    const cell = cells[(at.weekday - 1) * 24 + at.hour];
    cell.raised += 1;
    const end = r.doneAt ?? now;
    if (r.dueAt && end.getTime() > r.dueAt.getTime()) cell.missed += 1;
  }
  return cells;
}

/** What the heatmap shows: the share that missed their target (default), or how many were raised. */
export type HeatMode = "missed" | "raised";
export const heatMode = (v: unknown): HeatMode => (v === "raised" ? "raised" : "missed");

/** A cell's share missed, 0–1; null when too few were raised to say (fewer than `min`). */
export const missedShare = (c: HeatCell, min = 3) => (c.raised >= min ? c.missed / c.raised : null);

/** Which of `steps` colour steps a value falls in (0 for the lowest), over 0..max. */
export function stepOf(value: number, max: number, steps: number): number {
  if (max <= 0 || value <= 0) return 0;
  return Math.min(steps - 1, Math.max(1, Math.ceil((value / max) * (steps - 1))));
}

// ---------------------------------------------------------------- Backlog ageing

/** Age buckets by whole days since raising, day-aligned so each opens an exact list. */
export const AGE_BUCKETS = [
  { key: "today", label: "Today", fromDays: 0, toDays: 0 },
  { key: "1-2d", label: "1–2 days", fromDays: 1, toDays: 2 },
  { key: "3-6d", label: "3–6 days", fromDays: 3, toDays: 6 },
  { key: "1-2w", label: "1–2 weeks", fromDays: 7, toDays: 13 },
  { key: "2-4w", label: "2–4 weeks", fromDays: 14, toDays: 27 },
  { key: "older", label: "4 weeks or more", fromDays: 28, toDays: null },
] as const;
export type AgeBucketKey = (typeof AGE_BUCKETS)[number]["key"];

/** Open requests per age bucket, by the calendar days between their raising and today. */
export function ageBuckets(created: Date[], today: DateTime): { key: AgeBucketKey; label: string; value: number; from: string | null; to: string }[] {
  const start = today.startOf("day");
  const counts = new Map<string, number>();
  // Each group from the start of its oldest day (Phase 396: worked out once, not for every request).
  const since = AGE_BUCKETS.map((b) => ({ key: b.key, ms: b.toDays === null ? -Infinity : start.minus({ days: b.toDays }).startOf("day").toMillis() }));
  for (const d of created) {
    const t = d.getTime();
    const b = since.find((x) => t >= x.ms)!;
    counts.set(b.key, (counts.get(b.key) ?? 0) + 1);
  }
  return AGE_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    value: counts.get(b.key) ?? 0,
    // The raising days the bucket covers, for the request list's received filter.
    from: b.toDays === null ? null : start.minus({ days: b.toDays }).toISODate()!,
    to: start.minus({ days: b.fromDays }).toISODate()!,
  }));
}

// ---------------------------------------------------------------- Workload

export type WorkloadRow = { id: string | null; name: string; open: number; overdue: number; oldestDays: number; ratio: number };

/** One technician's open requests (null: nobody's), as the database counts them. */
export type OpenLoad = { technicianId: string | null; name: string | null; open: number; overdue: number; oldest: Date };

/** The same from single requests. */
export function workloadRows(rows: { technicianId: string | null; name: string | null; createdAt: Date; overdue: boolean }[], now: Date): { rows: WorkloadRow[]; average: number } {
  const by = new Map<string, OpenLoad>();
  for (const r of rows) {
    const key = r.technicianId ?? "";
    const row = by.get(key) ?? { technicianId: r.technicianId, name: r.name, open: 0, overdue: 0, oldest: r.createdAt };
    row.open += 1;
    if (r.overdue) row.overdue += 1;
    if (r.createdAt < row.oldest) row.oldest = r.createdAt;
    by.set(key, row);
  }
  return workloadOf([...by.values()], now);
}

/**
 * Open and overdue requests per technician (unassigned left out of the average), each against the
 * team's average open load: `ratio` is 1 for an average load, 2 for twice it. Busiest first.
 */
export function workloadOf(loads: OpenLoad[], now: Date): { rows: WorkloadRow[]; average: number } {
  const people = loads.filter((r) => r.technicianId !== null);
  const average = people.length ? people.reduce((a, r) => a + r.open, 0) / people.length : 0;
  const out = loads.map((r) => ({
    id: r.technicianId,
    name: r.name ?? "Unassigned",
    open: r.open,
    overdue: r.overdue,
    oldestDays: Math.max(0, Math.floor((now.getTime() - r.oldest.getTime()) / 86_400_000)),
    ratio: r.technicianId !== null && average ? Math.round((r.open / average) * 10) / 10 : 0,
  }));
  out.sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
  return { rows: out, average: Math.round(average * 10) / 10 };
}
