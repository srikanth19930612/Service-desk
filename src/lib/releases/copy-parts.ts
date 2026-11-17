// Phase 199: Copy release, as the reference has it: "Select the stage-wise fields and related
// items, including their values, to be copied to the new release". These are the parts a release
// has here, grouped by stage as the reference groups them, all ticked to start with; the release's
// own fields are always copied. Pure.
import { boxesOf } from "./file-boxes";
import { hasStageSchedule } from "./stage-schedule";
import { RELEASE_STAGES } from "./stages";

/** `off`: not ticked to start with (the reference leaves only the stages' scheduled dates unticked). */
export type CopyItem = { key: string; label: string; off?: boolean };
export type CopyGroup = { stage: string; label: string; items: CopyItem[] };

const notes = (stage: string): CopyItem => ({ key: `notes:${stage}`, label: "Stage notes" });
const tasks = (stage: string): CopyItem => ({ key: `tasks:${stage}`, label: "Tasks" });
/** Phase 202: a stage's own scheduled start and end (Development to Review). */
const schedule = (stage: string): CopyItem[] => (hasStageSchedule(stage) ? [{ key: `schedule:${stage}`, label: "Scheduled start and end", off: true }] : []);
/** Phase 203: the files in a stage's boxes (Planning's sections, Test cases, Issues found…). */
const files = (stage: string): CopyItem[] => (boxesOf(stage).length ? [{ key: `files:${stage}`, label: "Attachments" }] : []);

/** The choices, stage by stage (the reference's Release Fields are not a choice: they always come). */
export const RELEASE_COPY_GROUPS: CopyGroup[] = RELEASE_STAGES.map((s) => ({
  stage: s.key,
  label: s.label,
  items:
    s.key === "submission"
      ? [{ key: "roles", label: "Release roles" }, { key: "attachments", label: "Attachments" }, notes(s.key), tasks(s.key)]
      : s.key === "planning"
        ? // Phase 201: Impact details and Checklist, in the reference's order.
          [
            { key: "impact", label: "Impact details" },
            { key: "rollout", label: "Roll out plan" },
            { key: "backout", label: "Back out plan" },
            { key: "checklist", label: "Checklist" },
            ...files(s.key),
            { key: "downtime", label: "Downtime" },
            notes(s.key),
            tasks(s.key),
          ]
        : [notes(s.key), ...files(s.key), tasks(s.key), ...schedule(s.key)],
}));

export const RELEASE_COPY_KEYS: string[] = RELEASE_COPY_GROUPS.flatMap((g) => g.items.map((i) => i.key));

/** The parts asked for (the address's `p`, repeated, or the form's comma-separated list), known ones only. */
export function readCopyParts(raw: unknown): Set<string> {
  const values = (Array.isArray(raw) ? raw : [raw]).flatMap((v) => (typeof v === "string" ? v.split(",") : []));
  return new Set(values.map((v) => v.trim()).filter((v) => RELEASE_COPY_KEYS.includes(v)));
}

/** The stages whose stage notes, tasks or (Phase 202) scheduled dates are asked for. */
export function copyStages(parts: Set<string>, kind: "notes" | "tasks" | "schedule"): string[] {
  return RELEASE_STAGES.map((s) => s.key).filter((s) => parts.has(`${kind}:${s}`));
}
