// Release templates: starting values for the New release form and stage tasks added on create.
// Pure: no database access.
import { RELEASE_STAGE_LABEL, RELEASE_STAGES } from "./stages";

export const RELEASE_TEMPLATE_FIELDS = ["title", "description", "priorityId", "riskId", "siteId", "groupId", "servicesAffected", "impactDetails", "rolloutPlan", "backoutPlan", "checklist"] as const;
export type ReleaseTemplateField = (typeof RELEASE_TEMPLATE_FIELDS)[number];

export type ReleaseTemplateTask = { stage: string | null; title: string };

export function releaseTemplateDefaults(json: unknown): Partial<Record<ReleaseTemplateField, string>> {
  const out: Partial<Record<ReleaseTemplateField, string>> = {};
  if (!json || typeof json !== "object" || Array.isArray(json)) return out;
  for (const k of RELEASE_TEMPLATE_FIELDS) {
    const v = (json as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim()) out[k] = v;
  }
  return out;
}

/** Stored tasks; a stage that is not a release stage is dropped (the task stays, unstaged). */
export function releaseTemplateTasks(json: unknown): ReleaseTemplateTask[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((t) =>
    t && typeof t.title === "string" && t.title.trim()
      ? [{ stage: typeof t.stage === "string" && t.stage in RELEASE_STAGE_LABEL ? t.stage : null, title: t.title.trim().slice(0, 250) }]
      : [],
  );
}

const stageByName = (word: string) => {
  const w = word.trim().toLowerCase();
  return RELEASE_STAGES.find((s) => s.key === w || s.label.toLowerCase() === w)?.key ?? null;
};

/**
 * Tasks from the admin form: one per line, "Stage: task" or just "task". A prefix that is not a
 * release stage is refused, so a typo does not silently become part of the title.
 */
export function readReleaseTemplateTasks(text: string): { tasks: ReleaseTemplateTask[]; error?: string } {
  const tasks: ReleaseTemplateTask[] = [];
  for (const raw of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([A-Za-z ]{1,20}):\s*(.+)$/.exec(raw);
    const stage = m ? stageByName(m[1]) : null;
    if (m && !stage) return { tasks, error: `"${m[1]}" is not a release stage. Use one of: ${RELEASE_STAGES.map((s) => s.label).join(", ")}.` };
    tasks.push({ stage, title: (m ? m[2] : raw).slice(0, 250) });
  }
  if (tasks.length > 50) return { tasks, error: "Up to 50 tasks." };
  return { tasks };
}

export const releaseTasksAsText = (tasks: ReleaseTemplateTask[]) => tasks.map((t) => (t.stage ? `${RELEASE_STAGE_LABEL[t.stage]}: ${t.title}` : t.title)).join("\n");
