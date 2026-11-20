// Phase 202: a release stage's own schedule, as the reference shows it on each stage from
// Development to Review: Scheduled start and end, and Actual start and end ("Not configured" until
// set). Submission uses the release's own dates; Planning and Closure have none. Pure.
import { RELEASE_STAGE_LABEL } from "./stages";

export const SCHEDULED_STAGES = ["development", "testing", "uat", "deployment", "training", "review"] as const;
export type ScheduledStage = (typeof SCHEDULED_STAGES)[number];
export const hasStageSchedule = (stage: string): stage is ScheduledStage => (SCHEDULED_STAGES as readonly string[]).includes(stage);

export const SCHEDULE_FIELDS = [
  { key: "scheduledStart", label: "Scheduled start" },
  { key: "scheduledEnd", label: "Scheduled end" },
  { key: "actualStart", label: "Actual start" },
  { key: "actualEnd", label: "Actual end" },
] as const;
export type ScheduleField = (typeof SCHEDULE_FIELDS)[number]["key"];
export type StageSchedule = Record<ScheduleField, Date | null>;

export const EMPTY_SCHEDULE: StageSchedule = { scheduledStart: null, scheduledEnd: null, actualStart: null, actualEnd: null };

/**
 * Phase 268: what a stage's schedule draws on a calendar: its scheduled dates when either is set,
 * else its actual ones (`actual`, drawn dashed: a change's Release stage has only those); a start or an
 * end alone is a point on that day. Null when nothing is set. Both set: the scheduled ones.
 */
export function stageWindow(s: StageSchedule): { start: Date; end: Date; actual: boolean } | null {
  const pick = (start: Date | null, end: Date | null, actual: boolean) => ({ start: (start ?? end)!, end: (end ?? start)!, actual });
  if (s.scheduledStart || s.scheduledEnd) return pick(s.scheduledStart, s.scheduledEnd, false);
  if (s.actualStart || s.actualEnd) return pick(s.actualStart, s.actualEnd, true);
  return null;
}

/**
 * Phase 268: whether a window falls in [from, to): it starts before the period ends and ends after it
 * begins (one ending exactly where the period begins is outside); a point counts on its own moment.
 */
export const windowInPeriod = (w: { start: Date; end: Date }, from: Date, to: Date) => w.start < to && (w.end > w.start ? w.end > from : w.start >= from);

/** Each date must be readable and each end after its start; the problems by field, or null. */
export function scheduleProblems(s: StageSchedule): Record<string, string[]> | null {
  const out: Record<string, string[]> = {};
  for (const f of SCHEDULE_FIELDS) if (s[f.key] && Number.isNaN(s[f.key]!.getTime())) out[f.key] = ["Enter a date and time."];
  if (Object.keys(out).length) return out;
  if (s.scheduledStart && s.scheduledEnd && s.scheduledEnd <= s.scheduledStart) out.scheduledEnd = ["The scheduled end must be after the scheduled start."];
  if (s.actualStart && s.actualEnd && s.actualEnd <= s.actualStart) out.actualEnd = ["The actual end must be after the actual start."];
  return Object.keys(out).length ? out : null;
}

/**
 * The history's lines for what changed: "Testing scheduled start" from and to (ISO, as other dates
 * there). Phase 205: a change passes its own stage's label.
 */
export function scheduleChanges(stage: string, before: StageSchedule, after: StageSchedule, label: string = RELEASE_STAGE_LABEL[stage] ?? stage) {
  return SCHEDULE_FIELDS.filter((f) => (before[f.key]?.getTime() ?? null) !== (after[f.key]?.getTime() ?? null)).map((f) => ({
    field: `${stage}.${f.key}`,
    label: `${label} ${f.label.toLowerCase()}`,
    from: before[f.key]?.toISOString() ?? null,
    to: after[f.key]?.toISOString() ?? null,
  }));
}
