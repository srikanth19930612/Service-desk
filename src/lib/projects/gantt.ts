// Phase 145: the timeline arithmetic of the Project Gantt chart, kept pure for tests. Scheduled
// dates are calendar days (date fields saved at midnight UTC), so they are read in UTC, as the
// project pages show them; actual dates are moments, read in the viewer's zone.
import { DateTime } from "luxon";

export const GANTT_ZOOMS = { days: "Days", weeks: "Weeks", months: "Months" } as const;
export type GanttZoom = keyof typeof GANTT_ZOOMS;
export const GANTT_BASES = { scheduled: "Scheduled time", actual: "Actual time", both: "Both" } as const;
export type GanttBasis = keyof typeof GANTT_BASES;
export const TASK_FILTERS = { all: "All tasks", overdue: "Overdue tasks", pending: "Pending tasks", completed: "Completed tasks" } as const;
export type TaskFilter = keyof typeof TASK_FILTERS;

/** Width of one day column, by zoom. */
export const DAY_PX: Record<GanttZoom, number> = { days: 64, weeks: 14, months: 4 };
/** The most day columns drawn at each zoom; a longer range is cut and the page says so. */
export const MAX_DAYS: Record<GanttZoom, number> = { days: 400, weeks: 1100, months: 3700 };

const DAY = 86_400_000;
const pick = <T extends string>(v: unknown, keys: Record<T, string>, fallback: NoInfer<T>): T => (typeof v === "string" && v in keys ? (v as T) : fallback);
export const ganttZoom = (v: unknown) => pick(v, GANTT_ZOOMS, "days");
export const ganttBasis = (v: unknown) => pick(v, GANTT_BASES, "scheduled");
export const taskFilter = (v: unknown) => pick(v, TASK_FILTERS, "all");

/** yyyy-MM-dd of a stored date (UTC calendar day). */
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const addDays = (iso: string, n: number) => new Date(dayMs(iso) + n * DAY).toISOString().slice(0, 10);
/** A typed yyyy-MM-dd, or null. */
export const typedDay = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(dayMs(v)) ? v : null);

export type Span = { start: Date | null; end: Date | null };
/** The day of a moment in a zone. */
export const zonedDay = (d: Date, zone: string) => DateTime.fromJSDate(d, { zone }).toISODate()!;
/**
 * The first and last day of a span; one date alone is a one-day span; none is null. Calendar
 * days by default; moments (actual dates) read in `zone` when given.
 */
export function spanDays(span: Span, zone?: string): { from: string; to: string } | null {
  const a = span.start ?? span.end;
  const b = span.end ?? span.start;
  if (!a || !b) return null;
  const day = (d: Date) => (zone ? zonedDay(d, zone) : isoDay(d));
  const [from, to] = [day(a), day(b)].sort();
  return { from, to };
}

/**
 * The row a task hangs under: its milestone when that milestone is shown, else the project
 * (a person may see their own task under a milestone their role does not show them).
 */
export function taskParent(t: { milestoneId: string | null }, shownMilestones: Set<string>) {
  return t.milestoneId && shownMilestones.has(t.milestoneId) ? t.milestoneId : null;
}

/** The reference's Duration: whole days from start to end; one date alone counts 1, none 0. */
export function durationDays(...spans: Span[]) {
  const starts = spans.map((s) => s.start).filter((d): d is Date => Boolean(d));
  const ends = spans.map((s) => s.end).filter((d): d is Date => Boolean(d));
  if (!starts.length && !ends.length) return 0;
  if (!starts.length || !ends.length) return 1;
  const start = Math.min(...starts.map((d) => d.getTime()));
  const end = Math.max(...ends.map((d) => d.getTime()));
  return Math.max(Math.round((end - start) / DAY), 0);
}

/** Whether a task counts under the tasks filter. */
export function taskMatches(filter: TaskFilter, t: { status: string; dueDate: Date | null }, today: string) {
  const done = t.status === "COMPLETED" || t.status === "CANCELED";
  if (filter === "completed") return t.status === "COMPLETED";
  if (filter === "pending") return !done;
  if (filter === "overdue") return !done && t.dueDate !== null && isoDay(t.dueDate) < today;
  return true;
}

/** Holidays as a test on yyyy-MM-dd (recurring ones repeat every year). */
export function holidayTest(holidays: { date: Date; recurring: boolean }[]) {
  const once = new Set(holidays.filter((h) => !h.recurring).map((h) => isoDay(h.date)));
  const yearly = new Set(holidays.filter((h) => h.recurring).map((h) => isoDay(h.date).slice(5)));
  return (iso: string) => once.has(iso) || yearly.has(iso.slice(5));
}

export const isWeekend = (iso: string) => {
  const w = new Date(dayMs(iso)).getUTCDay();
  return w === 0 || w === 6;
};

export type Timeline = {
  /** The day columns drawn, in order (weekends and holidays left out when excluded). */
  days: string[];
  /** The range asked or worked out, before any cut. */
  from: string;
  to: string;
  /** Days left out before and after because the range was longer than the zoom draws. */
  cutBefore: number;
  cutAfter: number;
};

/** Days looked at in one range at most (about a century), so a mistyped year cannot hang the page. */
const SCAN_LIMIT = 40_000;

/**
 * The days the chart draws. Without a typed range: from the day before the earliest bar to
 * the day after the latest, today included. With "exclude holidays and weekends" those days
 * are not drawn at all, as in the reference. A range longer than the zoom draws keeps today in
 * view (a quarter of the way in) unless a start was typed, which then stays first.
 */
export function timeline(opts: { spans: { from: string; to: string }[]; today: string; from?: string | null; to?: string | null; zoom: GanttZoom; exclude?: ((iso: string) => boolean) | null }): Timeline {
  const ends = [...opts.spans.flatMap((s) => [s.from, s.to]), opts.today].sort();
  let from = opts.from ?? addDays(ends[0], -1);
  let to = opts.to ?? addDays(ends[ends.length - 1], 1);
  if (to < from) [from, to] = [to, from];
  const all: string[] = [];
  for (let d = from, n = 0; d <= to && n < SCAN_LIMIT; d = addDays(d, 1), n++) if (!opts.exclude?.(d)) all.push(d);
  const cap = MAX_DAYS[opts.zoom];
  let start = 0;
  if (all.length > cap && !opts.from) {
    const aim = addDays(opts.today, -Math.floor(cap / 4));
    const i = all.findIndex((d) => d >= aim);
    start = Math.max(0, Math.min(i < 0 ? all.length - cap : i, all.length - cap));
  }
  const days = all.slice(start, start + cap);
  return { days, from, to, cutBefore: start, cutAfter: all.length - start - days.length };
}

/**
 * The columns a span covers: from the first drawn day on or after its start to the last drawn
 * day on or before its end. Null when nothing of it is drawn.
 */
export function barColumns(days: string[], span: { from: string; to: string }): { start: number; end: number } | null {
  let start = -1;
  let end = -1;
  for (let i = 0; i < days.length; i++) {
    if (days[i] >= span.from && days[i] <= span.to) {
      if (start < 0) start = i;
      end = i;
    }
  }
  return start < 0 ? null : { start, end };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "19 Oct, 26", as the reference heads its day columns. */
export const dayLabel = (iso: string) => `${iso.slice(8)} ${MONTHS[Number(iso.slice(5, 7)) - 1]}, ${iso.slice(2, 4)}`;

/** The header cells over the day columns: one per day, per week (Monday first) or per month. */
export function headerCells(days: string[], zoom: GanttZoom): { label: string; span: number; weekend?: boolean; title?: string }[] {
  if (zoom === "days") return days.map((d) => ({ label: dayLabel(d).slice(0, 6), title: dayLabel(d), span: 1, weekend: isWeekend(d) }));
  const key = (iso: string) => {
    if (zoom === "months") return iso.slice(0, 7);
    const w = (new Date(dayMs(iso)).getUTCDay() + 6) % 7;
    return addDays(iso, -w);
  };
  const out: { key: string; label: string; span: number; title?: string }[] = [];
  for (const d of days) {
    const k = key(d);
    const last = out[out.length - 1];
    if (last?.key === k) last.span++;
    else if (zoom === "months") out.push({ key: k, label: `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`, span: 1 });
    // A week is a narrow column: its Monday, with the full name on hover.
    else out.push({ key: k, label: dayLabel(k), title: `Week of ${dayLabel(k)}`, span: 1 });
  }
  return out.map((c) => (c.title ? { label: c.label, span: c.span, title: c.title } : { label: c.label, span: c.span }));
}

/** The expanded rows after one is toggled (the `open` list in the address). */
export function toggleOpen(open: string[], id: string) {
  return open.includes(id) ? open.filter((x) => x !== id) : [...open, id];
}
