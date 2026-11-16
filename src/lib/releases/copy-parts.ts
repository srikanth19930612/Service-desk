// Phase 199: Copy release, as the reference has it: "Select the stage-wise fields and related
// items, including their values, to be copied to the new release". These are the parts a release
// has here, grouped by stage as the reference groups them, all ticked to start with; the release's
// own fields are always copied. Pure.
import { RELEASE_STAGES } from "./stages";

export type CopyItem = { key: string; label: string };
export type CopyGroup = { stage: string; label: string; items: CopyItem[] };

const notes = (stage: string): CopyItem => ({ key: `notes:${stage}`, label: "Stage notes" });
const tasks = (stage: string): CopyItem => ({ key: `tasks:${stage}`, label: "Tasks" });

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
            { key: "downtime", label: "Downtime" },
            notes(s.key),
            tasks(s.key),
          ]
        : [notes(s.key), tasks(s.key)],
}));

export const RELEASE_COPY_KEYS: string[] = RELEASE_COPY_GROUPS.flatMap((g) => g.items.map((i) => i.key));

/** The parts asked for (the address's `p`, repeated, or the form's comma-separated list), known ones only. */
export function readCopyParts(raw: unknown): Set<string> {
  const values = (Array.isArray(raw) ? raw : [raw]).flatMap((v) => (typeof v === "string" ? v.split(",") : []));
  return new Set(values.map((v) => v.trim()).filter((v) => RELEASE_COPY_KEYS.includes(v)));
}

/** The stages whose stage notes, and whose tasks, are asked for. */
export function copyStages(parts: Set<string>, kind: "notes" | "tasks"): string[] {
  return RELEASE_STAGES.map((s) => s.key).filter((s) => parts.has(`${kind}:${s}`));
}
