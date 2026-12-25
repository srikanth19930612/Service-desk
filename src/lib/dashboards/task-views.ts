// Phase 437: the ways the Activities dashboard's task list can be narrowed. Pure, for the list in
// the browser, the reading behind it and the tests.
import { DateTime } from "luxon";

export const TASK_VIEWS = { mine: "Mine", overdue: "Overdue", week: "Due this week", all: "Everyone's" } as const;
export type TaskView = keyof typeof TASK_VIEWS;
export const isTaskView = (v: unknown): v is TaskView => typeof v === "string" && Object.hasOwn(TASK_VIEWS, v);

export type Week = { from: DateTime; to: DateTime };

/** The calendar week around `now` in the zone: from its first weekday, seven days, the end not included. */
export function weekAround(now: Date, zone: string, firstWeekday: number): Week {
  const day = DateTime.fromJSDate(now, { zone }).startOf("day");
  const from = day.minus({ days: (day.weekday - firstWeekday + 7) % 7 });
  return { from, to: from.plus({ days: 7 }) };
}

/** Whether one of the person's open tasks belongs in a view. A whole-day task is due on its calendar day, whatever the zone. */
export function inTaskView(t: { dueAt: Date | null; wholeDay: boolean; overdue: boolean }, view: TaskView, week: Week, zone: string): boolean {
  if (view === "overdue") return t.overdue;
  if (view !== "week") return true;
  if (!t.dueAt) return false;
  const due = t.wholeDay ? DateTime.fromJSDate(t.dueAt, { zone: "utc" }).setZone(zone, { keepLocalTime: true }) : DateTime.fromJSDate(t.dueAt, { zone });
  return due >= week.from && due < week.to;
}

/** A task's address as its kind and id: a record's task, or an activity of its own. Null for anything else. */
export function taskOf(href: string): { kind: "request" | "work" | "project" | "activity"; id: string } | null {
  const m = /^\/(?:tasks\/(request|work|project)|(activities))\/([A-Za-z0-9_-]{1,64})$/.exec(href);
  if (!m || m[3] === "new") return null;
  return { kind: m[2] ? "activity" : (m[1] as "request" | "work" | "project"), id: m[3] };
}
