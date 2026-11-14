// Phase 178: a project task made from a task template (the reference's "Add Task from Template"):
// the template's title, description, type, group, priority, cost and reminder; its estimate in
// whole hours (projects count hours); and a due day that many hours from now, in the desk's
// time zone (project tasks are due on a calendar day). Pure.
import { DateTime } from "luxon";

export type TaskTemplateRow = {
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

export function templateTaskInput(t: TaskTemplateRow, opts: { now: Date; zone: string; milestoneId: string | null; ownerId: string | null }) {
  const due = t.dueInHours ? DateTime.fromJSDate(opts.now, { zone: opts.zone }).plus({ hours: t.dueInHours }).toISODate() : null;
  return {
    title: t.title,
    description: t.description,
    milestoneId: opts.milestoneId,
    ownerId: opts.ownerId,
    taskTypeId: t.taskTypeId,
    groupId: t.groupId,
    priorityId: t.priorityId,
    // A started hour counts: 90 minutes is 2 hours, 10 minutes is 1.
    estimatedHours: t.estimatedMinutes ? Math.max(1, Math.ceil(t.estimatedMinutes / 60)) : null,
    additionalCost: t.additionalCost === null ? null : t.additionalCost.toString(),
    notifyBeforeMinutes: t.notifyBeforeMinutes,
    dueDate: due ? new Date(`${due}T00:00:00Z`) : null,
  };
}

/** Whether a task template is offered in projects: switched on, for projects or for every module. */
export const offeredInProjects = (t: { isActive: boolean; modules: string[] }) => t.isActive && (!t.modules.length || t.modules.includes("PROJECT"));
