// Phase 176: the views of a project's Milestones tab, as the reference has them (On Track,
// Overdue, Completed On Time, Completed with Delay), and the schedule note under each due date.
// The same reading as the Summary tab's charts (summary.ts): an open milestone is overdue once
// the day of its schedule end has passed; a completed one was late when it ended (in the desk's
// time zone) after the day it was due; one with no schedule end is on track or on time. Pure.
import { dayIn } from "./summary";

export const MILESTONE_VIEWS = {
  all: "All milestones",
  onTrack: "On track",
  overdue: "Overdue",
  completedOnTime: "Completed on time",
  completedLate: "Completed with delay",
} as const;
export type MilestoneView = keyof typeof MILESTONE_VIEWS;
export const isMilestoneView = (v: unknown): v is MilestoneView => typeof v === "string" && Object.hasOwn(MILESTONE_VIEWS, v);

export type MilestoneTiming = { done: boolean; dueDate: Date | null; actualEnd: Date | null };

/** Schedule ends are calendar days kept at UTC midnight. */
const scheduledDay = (d: Date) => d.toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * How many days a milestone is (or was) behind its schedule end: today against the end for an
 * open one, its actual end for a completed one. 0 when it is on schedule; null without a schedule end.
 */
export function milestoneDelay(m: MilestoneTiming, today: string, zone?: string): number | null {
  if (!m.dueDate) return null;
  const due = scheduledDay(m.dueDate);
  if (!m.done) return Math.max(0, daysBetween(due, today));
  return m.actualEnd ? Math.max(0, daysBetween(due, dayIn(m.actualEnd, zone))) : 0;
}

/** Which of the four views a milestone falls in. */
export function milestoneBucket(m: MilestoneTiming, today: string, zone?: string): Exclude<MilestoneView, "all"> {
  const late = (milestoneDelay(m, today, zone) ?? 0) > 0;
  if (m.done) return late ? "completedLate" : "completedOnTime";
  return late ? "overdue" : "onTrack";
}

export const inMilestoneView = (view: MilestoneView, m: MilestoneTiming, today: string, zone?: string) => view === "all" || milestoneBucket(m, today, zone) === view;

/** The note under a schedule end: "On schedule" or "2 days delay"; null without one. */
export function scheduleNote(m: MilestoneTiming, today: string, zone?: string): { text: string; late: boolean } | null {
  const delay = milestoneDelay(m, today, zone);
  if (delay === null) return null;
  return delay ? { text: `${delay} ${delay === 1 ? "day" : "days"} delay`, late: true } : { text: "On schedule", late: false };
}

/** The bulk actions of the tab, as the toolbar names them. */
export const MILESTONE_OPS = ["close", "pickup", "assign", "delete"] as const;
export type MilestoneOp = (typeof MILESTONE_OPS)[number];
export const isMilestoneOp = (v: unknown): v is MilestoneOp => typeof v === "string" && (MILESTONE_OPS as readonly string[]).includes(v);

// Phase 190: Delete moves milestones to the project's trash.
const DONE_WORD: Record<MilestoneOp, string> = { close: "closed", pickup: "picked up", assign: "assigned", delete: "moved to the trash" };

/** "2 milestone(s) closed. 1 could not be closed: Close the milestone's open tasks first (3 open)." */
export function bulkMessage(op: MilestoneOp, done: number, skipped: number, reason?: string) {
  const word = DONE_WORD[op];
  const rest = skipped ? ` ${skipped} could not be ${word}${reason ? `: ${reason}` : "."}` : "";
  return `${done} milestone(s) ${word}.${rest}`;
}
