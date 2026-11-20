// The reference's maintenance list and record: IDs per kind, the four states, schedule types and
// the record's month calendar. Pure.
import { DateTime } from "luxon";
import type { MaintenanceKind, Prisma, WindowRecurrence } from "@/generated/prisma/client";

/** The reference's IDs: RQM-2 for requests, CHM-1 for changes, TKM-1 for tasks (the default prefixes). */
export const MAINTENANCE_PREFIX: Record<MaintenanceKind, string> = { REQUEST: "RQM-", CHANGE: "CHM-", TASK: "TKM-" };
export const MAINTENANCE_KIND_LABEL: Record<MaintenanceKind, string> = { REQUEST: "Request", CHANGE: "Change", TASK: "Task" };

/** Phase 255: the prefixes set in Maintenance settings, by kind. */
export const prefixesOf = (s: { requestPrefix: string; changePrefix: string; taskPrefix: string }): Record<MaintenanceKind, string> => ({ REQUEST: s.requestPrefix, CHANGE: s.changePrefix, TASK: s.taskPrefix });

export const maintenanceRef = (s: { kind: MaintenanceKind; number: number }, prefixes: Record<MaintenanceKind, string> = MAINTENANCE_PREFIX) => `${prefixes[s.kind]}${s.number}`;

/** The list's modules, as the reference's Requests / Changes / Tasks switch. */
export const MAINTENANCE_MODULES = { requests: "Requests", changes: "Changes", tasks: "Tasks" } as const;
export type MaintenanceModule = keyof typeof MAINTENANCE_MODULES;
export const MODULE_KIND: Record<MaintenanceModule, MaintenanceKind> = { requests: "REQUEST", changes: "CHANGE", tasks: "TASK" };
export const moduleOf = (v: unknown): MaintenanceModule => (typeof v === "string" && v in MAINTENANCE_MODULES ? (v as MaintenanceModule) : "requests");
export const moduleOfKind = (kind: MaintenanceKind): MaintenanceModule => (kind === "CHANGE" ? "changes" : kind === "TASK" ? "tasks" : "requests");

export const MAINTENANCE_STATES = { active: "Active", suspended: "Suspended", completed: "Completed", failed: "Failed" } as const;
export type MaintenanceState = keyof typeof MAINTENANCE_STATES;
export const stateFilterOf = (v: unknown): MaintenanceState | "all" => (typeof v === "string" && v in MAINTENANCE_STATES ? (v as MaintenanceState) : "all");

type StateFields = { isActive: boolean; nextRunAt: Date | null; lastRunFailed: boolean };

/**
 * A schedule's state: Suspended when turned off, else Failed when its last run raised nothing,
 * else Completed when no run is left, else Active. Each schedule has exactly one.
 */
export function maintenanceState(s: StateFields): MaintenanceState {
  if (!s.isActive) return "suspended";
  if (s.lastRunFailed) return "failed";
  if (!s.nextRunAt) return "completed";
  return "active";
}

/** The same states as a database filter, so the list pages and counts them. */
export function stateWhere(state: MaintenanceState): Prisma.MaintenanceScheduleWhereInput {
  switch (state) {
    case "suspended":
      return { isActive: false };
    case "failed":
      return { isActive: true, lastRunFailed: true };
    case "completed":
      return { isActive: true, lastRunFailed: false, nextRunAt: null };
    case "active":
      return { isActive: true, lastRunFailed: false, nextRunAt: { not: null } };
  }
}

export const STATE_COLOUR: Record<MaintenanceState, string> = { active: "#0ca30c", suspended: "#94a3b8", completed: "#2a78d6", failed: "#d03b3b" };

/** The list's two layouts: the reference's List View and Template View (each row two lines). */
export const MAINTENANCE_LAYOUTS = { list: "List View", template: "Template View" } as const;
export type MaintenanceLayout = keyof typeof MAINTENANCE_LAYOUTS;
export const layoutOf = (v: unknown): MaintenanceLayout => (v === "template" ? "template" : "list");

type ColourFields = { priorityId: string | null; changeTypeId: string | null; requestFields: Prisma.JsonValue };

/**
 * The value a row is coloured by: what the schedule itself sets for that field (the request's
 * status, category and level, the priority, the change type). One the schedule leaves to its
 * template counts as none, so the row takes the default colour, as its cells show none.
 */
export function colourValueOf(s: ColourFields, field: string): string | null {
  const rf = s.requestFields && typeof s.requestFields === "object" && !Array.isArray(s.requestFields) ? (s.requestFields as Record<string, unknown>) : {};
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  switch (field) {
    case "priority":
      return s.priorityId;
    case "changeType":
      return s.changeTypeId;
    case "status":
      return str(rf.statusId);
    case "category":
      return str(rf.categoryId);
    case "level":
      return str(rf.levelId);
    default:
      return null;
  }
}

/** Requests only: the kind of request each run raises. */
export const REQUEST_TYPES = { both: "Both", incident: "Incident", service: "Service" } as const;
export type RequestTypeFilter = keyof typeof REQUEST_TYPES;
export const requestTypeOf = (v: unknown): RequestTypeFilter => (v === "incident" || v === "service" ? v : "both");

/** The reference's Schedule Type. */
export const SCHEDULE_TYPE: Record<WindowRecurrence, string> = { NONE: "Once", DAILY: "Daily", WEEKLY: "Weekly", MONTHLY: "Monthly", YEARLY: "Yearly" };

/** The Generated tab's period, on when each record was raised. */
export const GENERATED_PERIODS = { all: "All", today: "Today", last7: "Last 7 days", last30: "Last 30 days", this_month: "This month", last_month: "Last month", custom: "Custom" } as const;
export type GeneratedPeriod = keyof typeof GENERATED_PERIODS;
export const generatedPeriodOf = (v: unknown): GeneratedPeriod => (typeof v === "string" && v in GENERATED_PERIODS ? (v as GeneratedPeriod) : "all");

/** A custom period's two days (yyyy-mm-dd, either may be left out), as the Generated tab's form posts them. */
export type CustomDays = { from?: string | null; to?: string | null };

const dayOf = (v: string | null | undefined, zone: string) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = DateTime.fromISO(v, { zone });
  return d.isValid ? d.startOf("day") : null;
};

/**
 * From and to (exclusive) of a Generated period, or null for all. A custom period runs from the
 * start of its first day to the end of its last, in the viewer's zone; days given the wrong way
 * round are swapped, and a side left empty is open.
 */
export function generatedRange(p: GeneratedPeriod, now: DateTime, custom: CustomDays = {}): { from: Date; to: Date } | null {
  const today = now.startOf("day");
  const tomorrow = today.plus({ days: 1 });
  const span = (from: DateTime, to: DateTime) => ({ from: from.toJSDate(), to: to.toJSDate() });
  switch (p) {
    case "all":
      return null;
    case "today":
      return span(today, tomorrow);
    case "last7":
      return span(today.minus({ days: 6 }), tomorrow);
    case "last30":
      return span(today.minus({ days: 29 }), tomorrow);
    case "this_month":
      return span(today.startOf("month"), today.startOf("month").plus({ months: 1 }));
    case "last_month":
      return span(today.startOf("month").minus({ months: 1 }), today.startOf("month"));
    case "custom": {
      const zone = now.zoneName ?? "UTC";
      let a = dayOf(custom.from, zone);
      let b = dayOf(custom.to, zone);
      if (!a && !b) return null;
      if (a && b && b < a) [a, b] = [b, a];
      return { from: (a ?? DateTime.fromMillis(0, { zone })).toJSDate(), to: (b ? b.plus({ days: 1 }) : DateTime.fromISO("9999-12-31", { zone })).toJSDate() };
    }
  }
}

export type CalendarDay = { date: string; day: number; inMonth: boolean; today: boolean; weekend: boolean; generated: boolean; scheduled: boolean };

/**
 * The record's month: whole weeks from the first weekday, each day marked when a record was
 * raised on it or a run is still to come. Days are the viewer's, in `zone`.
 */
export function monthDays(month: DateTime, first: number, now: DateTime, generated: Date[], scheduled: Date[]): CalendarDay[] {
  const zone = month.zoneName ?? "UTC";
  const key = (d: Date) => DateTime.fromJSDate(d, { zone }).toISODate();
  const gen = new Set(generated.map(key));
  const sch = new Set(scheduled.map(key));
  const start = month.startOf("month");
  const gridStart = start.minus({ days: (start.weekday - first + 7) % 7 });
  const last = start.endOf("month").startOf("day");
  const gridEnd = last.plus({ days: 7 - ((last.weekday - first + 7) % 7) });
  const today = now.setZone(zone).toISODate();
  const days: CalendarDay[] = [];
  for (let d = gridStart; d < gridEnd; d = d.plus({ days: 1 })) {
    const date = d.toISODate()!;
    days.push({ date, day: d.day, inMonth: d.hasSame(start, "month"), today: date === today, weekend: d.weekday >= 6, generated: gen.has(date), scheduled: sch.has(date) });
  }
  return days;
}
