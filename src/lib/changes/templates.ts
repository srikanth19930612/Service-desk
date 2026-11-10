// Change templates: defaults, tasks and the workflow rule for standard (pre-approved) changes.
// Pure: no database access.
import { CHANGE_STAGE_LABEL, CHANGE_STAGES } from "./stages";

/** Change form fields a template can fill in. Roles, schedule and closure are left to the change. */
export const TEMPLATE_DEFAULT_KEYS = [
  "title",
  "description",
  "priorityId",
  "impactId",
  "urgencyId",
  "riskId",
  "reasonId",
  "siteId",
  "groupId",
  "categoryId",
  "cabId",
  "servicesAffected",
  "impactDetails",
  "rolloutPlan",
  "backoutPlan",
  "checklist",
] as const;
export type TemplateDefaultKey = (typeof TEMPLATE_DEFAULT_KEYS)[number];

export type TemplateTask = { stage: string | null; title: string; description?: string };

/** Stored defaults, keeping only known keys with text values. */
export function parseTemplateDefaults(json: unknown): Partial<Record<TemplateDefaultKey, string>> {
  const out: Partial<Record<TemplateDefaultKey, string>> = {};
  if (!json || typeof json !== "object" || Array.isArray(json)) return out;
  for (const k of TEMPLATE_DEFAULT_KEYS) {
    const v = (json as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim()) out[k] = v;
  }
  return out;
}

export function parseTemplateTasks(json: unknown): TemplateTask[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((t) =>
    t && typeof t.title === "string" && t.title.trim()
      ? [{ stage: typeof t.stage === "string" ? t.stage : null, title: t.title, ...(typeof t.description === "string" && t.description ? { description: t.description } : {}) }]
      : [],
  );
}

const stageByName = (word: string) => {
  const w = word.trim().toLowerCase();
  return CHANGE_STAGES.find((s) => s.key === w || s.label.toLowerCase() === w)?.key ?? null;
};

/**
 * Tasks from the admin form: one per line, "Stage: task" or just "task" (no stage). The stage
 * may be written as its key or its label ("Implementation: Restart the service").
 */
export function readTemplateTasks(text: string, workflowStages: string[] | null): { tasks: TemplateTask[]; error?: string } {
  const tasks: TemplateTask[] = [];
  for (const raw of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([^:]{1,40}):\s*(.+)$/.exec(raw);
    const stage = m ? stageByName(m[1]) : null;
    const title = (m && stage ? m[2] : raw).slice(0, 250);
    if (stage && workflowStages && !workflowStages.includes(stage)) {
      return { tasks, error: `The workflow has no ${CHANGE_STAGE_LABEL[stage]} stage ("${raw}").` };
    }
    tasks.push({ stage, title });
  }
  if (tasks.length > 50) return { tasks, error: "Up to 50 tasks." };
  return { tasks };
}

export const tasksAsText = (tasks: TemplateTask[]) => tasks.map((t) => (t.stage ? `${CHANGE_STAGE_LABEL[t.stage] ?? t.stage}: ${t.title}` : t.title)).join("\n");

/**
 * The control behind standard changes: a pre-approved template must use a workflow without CAB
 * evaluation, and any other template a workflow with one (or the change type's default).
 */
export function templateWorkflowError(preApproved: boolean, workflowStages: string[] | null): string | null {
  if (preApproved && !workflowStages) return "A pre-approved template needs a workflow without CAB evaluation.";
  if (preApproved && workflowStages?.includes("cab")) return "A pre-approved template must use a workflow without CAB evaluation.";
  if (!preApproved && workflowStages && !workflowStages.includes("cab")) {
    return "This workflow skips CAB evaluation; only a pre-approved template may use it.";
  }
  return null;
}

/** Whether a change created from this template may use the template's workflow. */
export function templateWorkflowAllowed(template: { preApproved: boolean; workflow: { isActive: boolean; stages: string[] } | null }) {
  return Boolean(template.workflow?.isActive) && templateWorkflowError(template.preApproved, template.workflow!.stages) === null;
}
