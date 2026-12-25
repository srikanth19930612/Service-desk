// Phase 437: the Activities dashboard's tasks: the person's open tasks, those overdue or due this
// week, and everyone's, wherever they live (requests, problems, changes, releases, projects and
// activities). Read through listTasks, so only tasks of records the person may open.
import type { CurrentUser } from "@/lib/auth/user-context";
import { dayText } from "@/lib/history-values";
import { firstWeekday } from "@/lib/instance";
import { listTasks, type TaskRow } from "@/lib/my-tasks";
import { formatDateTime, zoneOf } from "@/lib/time";
import { inTaskView, weekAround, type TaskView } from "./task-views";

/** How many tasks the list shows, and how many are read to count them. */
export const TASKS_SHOWN = 25;
const TASKS_READ = 200;

export type WorkTask = { href: string; title: string; ref: string; owner: string | null; /** As the person reads it. */ due: string | null; overdue: boolean };
export type WorkTasks = {
  view: TaskView;
  /** Per view; a count that reached the reading limit is followed by "+". */
  counts: Record<TaskView, { n: number; more: boolean }>;
  rows: WorkTask[];
};

export async function workTasks(user: CurrentUser, view: TaskView, now = new Date()): Promise<WorkTasks> {
  const [mine, all, first] = await Promise.all([listTasks(user, { who: "mine", open: true }, TASKS_READ, now), listTasks(user, { who: "all", open: true }, TASKS_READ, now), firstWeekday()]);
  const zone = zoneOf(user);
  const week = weekAround(now, zone, first);
  const of = (v: TaskView): TaskRow[] => (v === "all" ? all.rows : mine.rows.filter((t) => inTaskView(t, v, week, zone)));
  const count = (v: TaskView) => ({ n: of(v).length, more: v === "all" ? all.more : v === "mine" && mine.more });
  return {
    view,
    counts: { mine: count("mine"), overdue: count("overdue"), week: count("week"), all: count("all") },
    rows: of(view)
      .slice(0, TASKS_SHOWN)
      .map((t) => ({ href: t.taskHref, title: t.title, ref: t.ref || t.module, owner: t.owner, due: t.dueAt ? (t.wholeDay ? dayText(t.dueAt) : formatDateTime(t.dueAt, zone)) : null, overdue: t.overdue })),
  };
}
