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
