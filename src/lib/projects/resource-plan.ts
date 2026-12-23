// Phase 150: a project's resource management, as the reference's: one row per member with the
// open tasks they own laid out on a timeline (hours of a day, days of a week, four weeks or two
// months), each row's load against the working time in that window, and flags for the time left
// free or the time over. Working time is the project site's operational hours, less its weekends
// and holidays (the SLA clock's calendar). Pure: the caller loads the tasks and the calendar.
import { DateTime } from "luxon";
import { businessMinutesBetween, isWithinBusinessHours, type BusinessCalendar } from "@/lib/requests/business-hours";
import { weekStartOf } from "@/lib/calendar-period";
import { isUtcMidnight } from "@/lib/history-values";
import { endOfDay } from "@/lib/tasks/progress";

export const RESOURCE_ZOOMS = [
  { value: "hours", label: "Hours" },
  { value: "days", label: "Days" },
  { value: "weeks", label: "Weeks" },
  { value: "months", label: "Months" },
] as const;
export type ResourceZoom = (typeof RESOURCE_ZOOMS)[number]["value"];

export const BAR_COLOURS = [
  { value: "priority", label: "Priority" },
  { value: "status", label: "Status" },
  { value: "type", label: "Task type" },
  { value: "none", label: "None" },
] as const;
export type BarColour = (typeof BAR_COLOURS)[number]["value"];

/** The reference's member filter takes ten at most. */
export const MAX_MEMBERS = 10;
/** Completed and canceled tasks take no one's time. */
export const DONE_STATUSES = ["COMPLETED", "CANCELED"] as const;

const pick = <T extends string>(list: readonly { value: T }[], v: unknown, fallback: NoInfer<T>): T => (list.some((o) => o.value === v) ? (v as T) : fallback);
export const resourceZoom = (v: unknown) => pick(RESOURCE_ZOOMS, v, "hours");
export const barColour = (v: unknown) => pick(BAR_COLOURS, v, "priority");

// The dataviz palette: categorical slots for statuses and task types, status steps for the flags.
export const CATEGORICAL = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#6250d6"] as const;
export const NEUTRAL = "#94a3b8";
/** Task types beyond the five categorical slots. */
export const OTHER = "#475569";
export const OVER = "#d03b3b";
export const FREE = "#2a78d6";
export const STATUS_COLOUR: Record<string, string> = { OPEN: CATEGORICAL[0], IN_PROGRESS: CATEGORICAL[1], COMPLETED: CATEGORICAL[2], ON_HOLD: CATEGORICAL[3], CANCELED: CATEGORICAL[4] };

export type CellKind = "working" | "nonworking" | "weekend" | "holiday";
export type Cell = { start: Date; end: Date; label: string; kind: CellKind };
export type Group = { label: string; span: number };
export type ResourceWindow = {
  zoom: ResourceZoom;
  from: Date;
  /** Exclusive. */
  to: Date;
  title: string;
  /** The day shown first, and the days the arrows move to. */
  anchor: string;
  previous: string;
  next: string;
  groups: Group[];
  cells: Cell[];
  /** The spans that get a free / over flag: each day, each week, or none. */
  marks: { start: Date; end: Date }[];
};

/** Whether a day of the calendar is a holiday, a closed day or a weekday not worked. */
function dayKind(day: DateTime, cal: BusinessCalendar): CellKind {
  const iso = day.setZone(cal.timeZone).toISODate()!;
  if (cal.holidays.some((h) => h.date === iso || (h.recurring && h.date.slice(5) === iso.slice(5)))) return "holiday";
  if (cal.exceptions?.some((e) => e.date === iso && !e.isWorkingDay)) return "nonworking";
  return "weekend";
}

/**
 * The window a zoom shows from the day asked for (or today): one day by the hour, seven days,
 * the four weeks from the start of that day's week (weeks starting on `first`, luxon weekday),
 * or two months by the day. The arrows move a whole window.
 */
export function resourceWindow(zoomValue: unknown, on: unknown, opts: { zone: string; first: number; now: Date; cal: BusinessCalendar }): ResourceWindow {
  const zoom = resourceZoom(zoomValue);
  const { zone, cal } = opts;
  const asked = typeof on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(on) ? DateTime.fromISO(on, { zone }) : null;
  const day = (asked?.isValid ? asked : DateTime.fromJSDate(opts.now, { zone })).startOf("day");
  const start = zoom === "weeks" ? weekStartOf(day, opts.first) : day;
  const step = zoom === "hours" ? { days: 1 } : zoom === "days" ? { days: 7 } : zoom === "weeks" ? { days: 28 } : { months: 2 };
  const end = start.plus(step);
  const cells: Cell[] = [];
  const marks: { start: Date; end: Date }[] = [];
  const groups: Group[] = [];
  const working = (s: DateTime, e: DateTime) => businessMinutesBetween(s.toJSDate(), e.toJSDate(), cal) > 0;
  if (zoom === "hours") {
    groups.push({ label: start.toFormat("d LLLL (ccc)"), span: 24 });
    for (let h = start; h < end; h = h.plus({ hours: 1 })) {
      const kind = isWithinBusinessHours(h.toJSDate(), cal) || working(h, h.plus({ hours: 1 })) ? "working" : working(h.startOf("day"), h.startOf("day").plus({ days: 1 })) ? "nonworking" : dayKind(h, cal);
      cells.push({ start: h.toJSDate(), end: h.plus({ hours: 1 }).toJSDate(), label: h.toFormat("HH:mm"), kind });
    }
  } else {
    for (let d = start; d < end; d = d.plus({ days: 1 })) {
      const kind = working(d, d.plus({ days: 1 })) ? "working" : dayKind(d, cal);
      cells.push({ start: d.toJSDate(), end: d.plus({ days: 1 }).toJSDate(), label: zoom === "days" ? d.toFormat("d LLL (ccc)") : d.toFormat("d"), kind });
      if (zoom === "days") marks.push({ start: d.toJSDate(), end: d.plus({ days: 1 }).toJSDate() });
    }
    if (zoom === "weeks") {
      for (let w = start; w < end; w = w.plus({ days: 7 })) {
        groups.push({ label: `${w.toFormat("LLL d")} – ${w.plus({ days: 6 }).toFormat("LLL d")}`, span: 7 });
        marks.push({ start: w.toJSDate(), end: w.plus({ days: 7 }).toJSDate() });
      }
    }
    if (zoom === "months") {
      for (let m = start; m < end; ) {
        const next = DateTime.min(m.startOf("month").plus({ months: 1 }), end);
        groups.push({ label: m.toFormat("LLLL yyyy"), span: Math.round(next.diff(m, "days").days) });
        m = next;
      }
    }
  }
  const last = end.minus({ days: 1 });
  return {
    zoom,
    from: start.toJSDate(),
    to: end.toJSDate(),
    title: zoom === "hours" ? start.toFormat("d LLL yyyy") : `${start.toFormat("d LLL yyyy")} – ${last.toFormat("d LLL yyyy")}`,
    anchor: day.toISODate()!,
    previous: day.minus(step).toISODate()!,
    next: day.plus(step).toISODate()!,
    groups,
    cells,
    marks,
  };
}

export type PlanTask = { id: string; ownerId: string | null; startDate: Date | null; dueDate: Date | null; status: string };

/**
 * Phase 410: a project task's scheduled start and end are calendar days kept at UTC midnight. On
 * the timeline they are those days in `zone`: from the midnight that begins the start day to the
 * one that ends the due day, so a task due on the 20th takes the 20th too, as the task page and
 * the Summary count it. A date that is a moment stays as it is.
 */
export function dayBounds(t: { startDate: Date | null; dueDate: Date | null }, zone: string) {
  return {
    startDate: t.startDate && isUtcMidnight(t.startDate) ? DateTime.fromISO(t.startDate.toISOString().slice(0, 10), { zone }).toJSDate() : t.startDate,
    dueDate: t.dueDate && isUtcMidnight(t.dueDate) ? endOfDay(t.dueDate, zone) : t.dueDate,
  };
}

/** A task is placed when it has a scheduled start and a later scheduled end. */
export const isScheduled = (t: { startDate: Date | null; dueDate: Date | null }) => Boolean(t.startDate && t.dueDate && t.dueDate > t.startDate);

/** The working minutes of a task between `from` and `to`. */
export function workMinutes(t: { startDate: Date | null; dueDate: Date | null }, from: Date, to: Date, cal: BusinessCalendar) {
  if (!isScheduled(t)) return 0;
  const s = t.startDate! > from ? t.startDate! : from;
  const e = t.dueDate! < to ? t.dueDate! : to;
  return e > s ? businessMinutesBetween(s, e, cal) : 0;
}

export type Bar<T> = { task: T; left: number; width: number; lane: number; cutStart: boolean; cutEnd: boolean };

/** The bars of `tasks` in the window, as shares of its time, each in the first lane free. */
export function placeBars<T extends PlanTask>(tasks: T[], from: Date, to: Date): Bar<T>[] {
  const total = to.getTime() - from.getTime();
  const lanes: number[] = [];
  return tasks
    .filter((t) => isScheduled(t) && t.dueDate! > from && t.startDate! < to)
    .sort((a, b) => a.startDate!.getTime() - b.startDate!.getTime() || a.dueDate!.getTime() - b.dueDate!.getTime())
    .map((task) => {
      const s = Math.max(task.startDate!.getTime(), from.getTime());
      const e = Math.min(task.dueDate!.getTime(), to.getTime());
      let lane = lanes.findIndex((end) => end <= s);
      if (lane < 0) lane = lanes.push(e) - 1;
      else lanes[lane] = e;
      return { task, left: ((s - from.getTime()) / total) * 100, width: ((e - s) / total) * 100, lane, cutStart: task.startDate!.getTime() < from.getTime(), cutEnd: task.dueDate!.getTime() > to.getTime() };
    });
}

export type Flag = { left: number; free: number; over: number };
export type PlanRow<T> = {
  key: string;
  label: string;
  /** Working minutes in the window; null for the unassigned row. */
  capacity: number | null;
  /** The row's open tasks, in the window or not. */
  count: number;
  load: number;
  flags: Flag[];
  bars: Bar<T>[];
  lanes: number;
  unscheduled: T[];
};

/**
 * One row per person (members first, in their order, then anyone else owning a task here) and,
 * when asked, an Unassigned row. A person's load is the working time of their tasks in the
 * window; each mark gets a flag with the time left free, or the time over when tasks overlap
 * beyond the working time. A fully used mark has no flag.
 */
export function planRows<T extends PlanTask>(
  tasks: T[],
  people: { id: string; name: string }[],
  win: Pick<ResourceWindow, "from" | "to" | "marks">,
  cal: BusinessCalendar,
  opts: { unassigned: boolean },
): PlanRow<T>[] {
  const total = win.to.getTime() - win.from.getTime();
  const capacity = businessMinutesBetween(win.from, win.to, cal);
  const row = (key: string, label: string, own: T[], person: boolean): PlanRow<T> => {
    const bars = placeBars(own, win.from, win.to);
    const flags = person
      ? win.marks.flatMap((m) => {
          const cap = businessMinutesBetween(m.start, m.end, cal);
          const used = own.reduce((n, t) => n + workMinutes(t, m.start, m.end, cal), 0);
          return cap === used ? [] : [{ left: ((m.start.getTime() - win.from.getTime()) / total) * 100, free: Math.max(cap - used, 0), over: Math.max(used - cap, 0) }];
        })
      : [];
    return {
      key,
      label,
      capacity: person ? capacity : null,
      count: own.length,
      load: own.reduce((n, t) => n + workMinutes(t, win.from, win.to, cal), 0),
      flags,
      bars,
      lanes: Math.max(1, ...bars.map((b) => b.lane + 1)),
      unscheduled: own.filter((t) => !isScheduled(t)),
    };
  };
  const rows: PlanRow<T>[] = [];
  if (opts.unassigned) rows.push(row("none", "Unassigned", tasks.filter((t) => !t.ownerId), false));
  for (const p of people) rows.push(row(p.id, p.name, tasks.filter((t) => t.ownerId === p.id), true));
  return rows;
}

/** Hours with one decimal at most: 1110 -> 18.5. */
export const hoursOf = (minutes: number) => Math.round(minutes / 6) / 10;

/** The colour and its name for a bar, by the setting. Task types take the categorical slots in their order, the rest "Other". */
export function barColourOf(
  by: BarColour,
  t: { status: string; priority?: { name: string; color: string | null } | null; taskTypeId?: string | null },
  types: { id: string; name: string }[],
  statusLabel: (s: string) => string,
): { colour: string; label: string } {
  if (by === "status") return { colour: STATUS_COLOUR[t.status] ?? NEUTRAL, label: statusLabel(t.status) };
  if (by === "type") {
    const i = types.findIndex((x) => x.id === t.taskTypeId);
    if (i < 0) return { colour: NEUTRAL, label: "No task type" };
    return i < CATEGORICAL.length ? { colour: CATEGORICAL[i], label: types[i].name } : { colour: OTHER, label: "Other task types" };
  }
  if (by === "priority") return t.priority ? { colour: t.priority.color || NEUTRAL, label: t.priority.name } : { colour: NEUTRAL, label: "Not assigned" };
  return { colour: NEUTRAL, label: "Task" };
}
