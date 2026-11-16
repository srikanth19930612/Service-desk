// Phase 198: a problem's, change's or release's "Add task from template", as the reference has it:
// the task templates offered for that kind of record (Setup > Task templates, "Offered in"), and the
// task each one makes. Pure; the server side is task-templates.ts.

export type WorkTemplateKind = "problem" | "change" | "release";
/** The Setup module a kind of record offers its task templates under. */
export const WORK_TEMPLATE_MODULE = { problem: "PROBLEM", change: "CHANGE", release: "RELEASE" } as const satisfies Record<WorkTemplateKind, string>;

/** Whether a task template is offered for this kind of record: switched on, and for its module or for every module. */
export const offeredForWork = (kind: WorkTemplateKind) => (t: { isActive: boolean; modules: string[] }) =>
  t.isActive && (!t.modules.length || t.modules.includes(WORK_TEMPLATE_MODULE[kind]));

export type WorkTemplateRow = {
  title: string;
  description: string | null;
  taskTypeId: string | null;
  groupId: string | null;
  priorityId: string | null;
  dueInHours: number | null;
  estimatedMinutes: number | null;
  additionalCost: { toString(): string } | null;
  notifyBeforeMinutes: number | null;
};

/**
 * The task a template makes on a problem, change or release: its title, description, type, group,
 * priority, estimate, cost and reminder, nobody's yet, due that many hours from now (these tasks are
 * due at a moment, as a request's are), on no stage of its own.
 */
export function workTemplateInput(t: WorkTemplateRow, now: Date) {
  return {
    title: t.title,
    description: t.description,
    taskTypeId: t.taskTypeId,
    groupId: t.groupId,
    priorityId: t.priorityId,
    estimatedMinutes: t.estimatedMinutes,
    additionalCost: t.additionalCost === null ? null : t.additionalCost.toString(),
    notifyBeforeMinutes: t.notifyBeforeMinutes,
    ownerId: null,
    dueAt: t.dueInHours ? new Date(now.getTime() + t.dueInHours * 3_600_000) : null,
    stage: null,
  };
}

/** At most this many templates in one go, as on a project. */
export const MAX_TEMPLATES_AT_ONCE = 20;
