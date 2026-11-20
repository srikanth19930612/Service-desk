// Phase 248: the reference's Resolution form logs a worklog with the resolution ("Add Worklog").
// Pure: reading its boxes.
import { enteredMinutes } from "./worklog-entry";

export type ResolutionWorklog = { minutes: number; worklogTypeId: string | null; description: string | null };

const MAX_MINUTES = 24 * 60 * 7;

/** The worklog asked for with the resolution: none when "Add worklog" is not ticked. */
export function readResolutionWorklog(input: { add: boolean; hours: string; minutes: string; typeId: string; description: string }): { worklog: ResolutionWorklog | null } | { error: string } {
  if (!input.add) return { worklog: null };
  const minutes = enteredMinutes(input.hours, input.minutes);
  if (minutes === null) return { error: "Enter the time taken." };
  if (Number.isNaN(minutes)) return { error: "Enter the time taken in hours and minutes." };
  if (minutes < 1) return { error: "Enter at least one minute." };
  if (minutes > MAX_MINUTES) return { error: "One entry can hold at most a week." };
  return { worklog: { minutes, worklogTypeId: input.typeId.trim() || null, description: input.description.trim().slice(0, 5000) || null } };
}
