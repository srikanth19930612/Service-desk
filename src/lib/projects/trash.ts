// Phase 190: a project's Trashed Milestones, as the reference keeps them. Deleting a milestone
// moves it to the trash with its tasks; from there it is restored or deleted for good, and the
// worker deletes it for good 30 days after it went. While in the trash a milestone and its tasks
// are left out everywhere else (lists, counts, the Gantt chart, reminders, the Activities queue,
// the task page): every read of milestones or project tasks spreads LIVE_MILESTONE / LIVE_TASK
// into its filter. The trash view, restoring and purging are the only readers of trashed rows.
// Pure: the milestones tab (a client component) reads the periods from here.
import { DateTime } from "luxon";
import { createdRange } from "@/lib/activity-queue";

/** A milestone not in the trash. */
export const LIVE_MILESTONE = { deletedAt: null };
/** A project task whose milestone is not in the trash. */
export const LIVE_TASK = { trashedAt: null };

/** Days a milestone stays in the trash before the worker deletes it for good, unless Setup > Data retention says otherwise (Phase 381). */
export const MILESTONE_TRASH_DAYS = 30;

/** The trash view's filter on when a milestone went to the trash, as the reference offers it. */
export const TRASH_PERIODS = {
  all: "All",
  last_24_hours: "Last 24 hours",
  this_week: "This week",
  last_week: "Last week",
} as const;
export type TrashPeriod = keyof typeof TRASH_PERIODS;
export const trashPeriodOf = (v: unknown): TrashPeriod => (typeof v === "string" && v in TRASH_PERIODS ? (v as TrashPeriod) : "all");

/** The deletedAt filter of a period (null for All); weeks start on `first` (luxon weekday) in `zone`. Pure. */
export function trashRange(period: TrashPeriod, now: Date, zone: string, first: number): { gte: Date; lt: Date } | null {
  if (period === "all") return null;
  const r = createdRange(period, DateTime.fromJSDate(now).setZone(zone), first);
  return { gte: r.from, lt: r.to };
}

/** The moment before which a trashed milestone is deleted for good (Phase 381: `days` from Setup > Data retention). Pure. */
export const trashCutoff = (now: Date, days = MILESTONE_TRASH_DAYS) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
