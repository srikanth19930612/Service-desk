// The reference's Activities queue: the requests a technician works on and the tasks they own,
// in one list or board. This file holds the pure parts (views, the created-time filter, sorting
// and board columns); activity-queue-data.ts loads the rows.
import { DateTime } from "luxon";
import { weekStartOf } from "@/lib/calendar-period";
import { dayText } from "@/lib/history-values";
import { endOfDay, startOfDay } from "@/lib/tasks/progress";
import { formatDateTime } from "@/lib/time";

export const ACTIVITY_VIEWS = {
  mine: "My Pending Activities",
  "mine-all": "All My Activities",
  group: "My Group Pending Activities",
  "mine-unassigned": "My Pending & Group Unassigned",
  all: "All Pending Activities",
} as const;
export type ActivityView = keyof typeof ACTIVITY_VIEWS;
/** Earlier names of the views, still accepted in links. */
const VIEW_ALIASES: Record<string, ActivityView> = { "mine-any": "mine-all" };
export const activityView = (v: unknown): ActivityView =>
  typeof v === "string" ? (v in ACTIVITY_VIEWS ? (v as ActivityView) : (VIEW_ALIASES[v] ?? "mine")) : "mine";

export const SHOWING = { all: "All Activities", requests: "Only Requests", tasks: "Only Tasks" } as const;
export type Showing = keyof typeof SHOWING;
export const showingOf = (v: unknown): Showing => (typeof v === "string" && v in SHOWING ? (v as Showing) : "all");

/** The reference's time filter, on the time each activity was created. */
export const TIME_RANGES = {
  last_30_days: "Last 30 days",
  last_24_hours: "Last 24 hours",
  this_week: "This week",
  last_week: "Last week",
  last_90_days: "Last 90 days",
  this_month: "This month",
  this_quarter: "This quarter",
  this_year: "This year",
  last_quarter: "Last quarter",
  last_year: "Last year",
  last_365_days: "Last 365 days",
} as const;
export type TimeRange = keyof typeof TIME_RANGES;
export const timeRangeOf = (v: unknown): TimeRange => (typeof v === "string" && v in TIME_RANGES ? (v as TimeRange) : "last_30_days");

/**
 * From and to (exclusive) of a time filter. "Last N days" runs from the start of the day N days
 * ago to the end of today; weeks, months, quarters and years are whole periods.
 */
export function createdRange(key: TimeRange, now: DateTime, first: number) {
  const today = now.startOf("day");
  const tomorrow = today.plus({ days: 1 });
  const week = weekStartOf(today, first);
  const quarter = today.startOf("quarter");
  const span = (from: DateTime, to: DateTime) => ({ from: from.toJSDate(), to: to.toJSDate() });
  switch (key) {
    case "last_24_hours":
      return span(now.minus({ hours: 24 }), now);
    case "this_week":
      return span(week, week.plus({ weeks: 1 }));
    case "last_week":
      return span(week.minus({ weeks: 1 }), week);
    case "this_month":
      return span(today.startOf("month"), today.startOf("month").plus({ months: 1 }));
    case "this_quarter":
      return span(quarter, quarter.plus({ quarters: 1 }));
    case "last_quarter":
      return span(quarter.minus({ quarters: 1 }), quarter);
    case "this_year":
      return span(today.startOf("year"), today.startOf("year").plus({ years: 1 }));
    case "last_year":
      return span(today.startOf("year").minus({ years: 1 }), today.startOf("year"));
    default:
      return span(today.minus({ days: Number(key.split("_")[1]) }), tomorrow);
  }
}

export const MODES = { list: "List", board: "Board" } as const;
export type Mode = keyof typeof MODES;
export const modeOf = (v: unknown): Mode => (v === "board" ? "board" : "list");

export const GROUP_BY = { status: "Status", priority: "Priority", owner: "Owner/Technician", module: "Module" } as const;
export type GroupBy = keyof typeof GROUP_BY;
export const groupByOf = (v: unknown): GroupBy => (typeof v === "string" && v in GROUP_BY ? (v as GroupBy) : "status");

export const DENSITY = { compact: "Compact", comfort: "Comfort" } as const;
export type Density = keyof typeof DENSITY;
export const densityOf = (v: unknown): Density => (v === "comfort" ? "comfort" : "compact");

export const SORTS = {
  createdBy: "Created By",
  created: "Created Time",
  due: "Due By",
  group: "Group",
  id: "ID",
  owner: "Owner/Technician",
  priority: "Priority",
  scheduledEnd: "Scheduled End Time",
  scheduledStart: "Scheduled Start Time",
  site: "Site",
  status: "Status",
  subject: "Subject",
} as const;
export type SortKey = keyof typeof SORTS;
export const sortOf = (v: unknown): SortKey => (typeof v === "string" && v in SORTS ? (v as SortKey) : "created");
/** Newest first by default, as the reference lists them. */
export const sortDirOf = (v: unknown): "asc" | "desc" => (v === "asc" ? "asc" : "desc");

/** Where a card comes from: a request, or a task of a request, problem / change / release, project, or a standalone activity. */
export type QueueSource = "request" | "request-task" | "work" | "project" | "activity";

export type QueueItem = {
  key: string;
  /** The record's own id, and where it comes from (to move it). */
  id: string;
  source: QueueSource;
  kind: "request" | "task";
  /** The request number; tasks have none. */
  number: number | null;
  /** The request's reference ("#27") or empty for tasks. */
  ref: string;
  title: string;
  href: string;
  /** Tasks: the record they belong to. */
  record: { label: string; href: string } | null;
  /** The reference's "Associated Module" (tasks only): Request, Problem, Milestone, General… */
  module: string;
  /** The card's heading: "Incident Request ID: #33", "Milestone Task". */
  cardLabel: string;
  createdBy: string;
  createdAt: Date;
  dueAt: Date | null;
  overdue: boolean;
  /** The board column: the request status, or the task status under the reference's name. */
  status: string;
  /** The status as the record itself names it ("Completed" for a task). */
  statusLabel: string;
  statusColor: string | null;
  done: boolean;
  /** Requests: First Call Resolution as it would be worked out now (the status dialog ticks it at first). */
  fcr?: boolean;
  priority: { id: string; name: string; color: string | null; sortOrder: number } | null;
  owner: string | null;
  ownerId: string | null;
  group: string | null;
  site: string | null;
  scheduledStart: Date | null;
  scheduledEnd: Date | null;
};

/**
 * Phase 411: a project task is due and scheduled by the day (`dueAt`, `scheduledStart` and
 * `scheduledEnd` are calendar days kept at midnight UTC). Every other activity has a date and time.
 */
export const onWholeDays = (item: QueueItem) => item.source === "project";

/** One of the item's due or scheduled dates as it is shown: the day alone for a project task, else with its time in `zone`. */
export const whenText = (item: QueueItem, at: Date, zone: string) => (onWholeDays(item) ? dayText(at) : formatDateTime(at, zone));

/** The task statuses under the reference's names; completed tasks sit with the closed requests. */
export const TASK_STATUS_NAME = { OPEN: "Open", IN_PROGRESS: "In Progress", ON_HOLD: "On Hold", COMPLETED: "Closed", CANCELED: "Canceled" } as const;

const text = (v: string | null) => v?.toLocaleLowerCase() ?? null;
/** The moment a due or scheduled date stands for: a day begins, or ends, at midnight in `zone`. */
const time = (item: QueueItem, v: Date | null, zone: string, edge: typeof startOfDay = endOfDay) => (v && onWholeDays(item) ? edge(v, zone) : v)?.getTime() ?? null;

function sortValue(item: QueueItem, key: SortKey, zone: string): string | number | null {
  switch (key) {
    case "createdBy":
      return text(item.createdBy);
    case "created":
      return item.createdAt.getTime();
    case "due":
      return time(item, item.dueAt, zone);
    case "group":
      return text(item.group);
    case "id":
      return item.number;
    case "owner":
      return text(item.owner);
    case "priority":
      return item.priority?.sortOrder ?? null;
    case "scheduledEnd":
      return time(item, item.scheduledEnd, zone);
    case "scheduledStart":
      return time(item, item.scheduledStart, zone, startOfDay);
    case "site":
      return text(item.site);
    case "status":
      return text(item.status);
    case "subject":
      return text(item.title);
  }
}

/** Sorted by one column; blanks always last, ties newest first. `zone`: where the person looking is. */
export function sortQueue(items: QueueItem[], key: SortKey, dir: "asc" | "desc", zone: string) {
  const sign = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const x = sortValue(a, key, zone);
    const y = sortValue(b, key, zone);
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      return (x < y ? -1 : 1) * sign;
    }
    return b.createdAt.getTime() - a.createdAt.getTime();
  });
}

export type QueueColumn = { key: string; label: string; color: string | null; items: QueueItem[] };

/** The key of the column for no priority or no owner. */
export const UNASSIGNED = "unassigned";

/** The column an activity sits in: a status by name, a priority or owner by id, or its module. */
export function columnKeyOf(item: QueueItem, by: GroupBy): string {
  if (by === "status") return item.status.toLocaleLowerCase();
  if (by === "priority") return item.priority?.id ?? UNASSIGNED;
  if (by === "owner") return item.ownerId ?? UNASSIGNED;
  return item.kind === "request" ? "requests" : "tasks";
}

/**
 * The board's columns, as the reference lists them: every status the shown kinds can take, by
 * name; "Unassigned" first, then every priority by name, or every technician by name (empty
 * ones too); and by module just Requests and Tasks. Priorities and owners are keyed by id, so
 * two of the same name stay apart.
 */
export function queueColumns(
  items: QueueItem[],
  by: GroupBy,
  lists: { statuses: { name: string; color: string | null }[]; priorities: { id: string; name: string; color: string | null }[]; owners?: { id: string; name: string }[] },
): QueueColumn[] {
  const columns = new Map<string, QueueColumn>();
  const add = (key: string, label: string, color: string | null = null) => {
    if (!columns.has(key)) columns.set(key, { key, label, color, items: [] });
    return columns.get(key)!;
  };
  if (by === "status") for (const s of lists.statuses) add(s.name.toLocaleLowerCase(), s.name, s.color);
  if (by === "priority") {
    add(UNASSIGNED, "Unassigned");
    for (const p of lists.priorities) add(p.id, p.name, p.color);
  }
  if (by === "owner") {
    add(UNASSIGNED, "Unassigned");
    for (const o of lists.owners ?? []) add(o.id, o.name);
  }
  if (by === "module") {
    add("requests", "Requests");
    add("tasks", "Tasks");
  }
  for (const item of items) {
    const key = columnKeyOf(item, by);
    const label = by === "status" ? item.status : by === "priority" ? (item.priority?.name ?? "Unassigned") : by === "owner" ? (item.owner ?? "Unassigned") : key;
    add(key, label, by === "status" ? item.statusColor : by === "priority" ? (item.priority?.color ?? null) : null).items.push(item);
  }
  const first = (c: QueueColumn) => (c.key === UNASSIGNED || c.key === "requests" ? 0 : 1);
  return [...columns.values()].sort((a, b) => first(a) - first(b) || a.label.localeCompare(b.label));
}

/** One of the details the list's column chooser offers, as the row shows it ("-" when blank). */
export function listDetail(item: QueueItem, key: string, zone: string): string {
  switch (key) {
    case "status":
      return item.statusLabel;
    case "priority":
      return item.priority?.name ?? "Unassigned";
    case "group":
      return item.group ?? "-";
    case "owner":
      return item.owner ?? "-";
    case "scheduledEnd":
      return item.scheduledEnd ? whenText(item, item.scheduledEnd, zone) : "-";
    case "scheduledStart":
      return item.scheduledStart ? whenText(item, item.scheduledStart, zone) : "-";
    case "site":
      return item.site ?? "-";
    default:
      return "-";
  }
}
