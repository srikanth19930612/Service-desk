// Phase 205: a change stage's own schedule, as the reference shows it: UAT has a "UAT Schedule"
// (scheduled and actual start and end), the Release stage a "Release Schedule" (actual start and end
// only); the other stages use the change's own dates or none. The checks and history lines are the
// release's (Phase 202). Pure.
import { EMPTY_SCHEDULE, SCHEDULE_FIELDS, type ScheduleField, type StageSchedule } from "@/lib/releases/stage-schedule";

export const CHANGE_SCHEDULE_FIELDS = {
  uat: ["scheduledStart", "scheduledEnd", "actualStart", "actualEnd"],
  release: ["actualStart", "actualEnd"],
} as const satisfies Record<string, readonly ScheduleField[]>;

export type ChangeScheduledStage = keyof typeof CHANGE_SCHEDULE_FIELDS;
export const hasChangeStageSchedule = (stage: string): stage is ChangeScheduledStage => Object.hasOwn(CHANGE_SCHEDULE_FIELDS, stage);

/** The stage's own dates, in the reference's order with their labels. */
export const changeScheduleFields = (stage: ChangeScheduledStage) => SCHEDULE_FIELDS.filter((f) => (CHANGE_SCHEDULE_FIELDS[stage] as readonly string[]).includes(f.key));

/** Only the stage's own dates: the others are always empty (the Release stage has no scheduled dates). */
export function onlyStageDates(stage: ChangeScheduledStage, s: StageSchedule): StageSchedule {
  const out = { ...EMPTY_SCHEDULE };
  for (const k of CHANGE_SCHEDULE_FIELDS[stage]) out[k] = s[k];
  return out;
}
