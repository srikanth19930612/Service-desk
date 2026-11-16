// Phase 178: the project page's "Add task from template": tasks made from the chosen task
// templates, each through the project's own task save (its rules, notifications and history).
// Server only; the task's fields come from task-template-input.ts.
import { db } from "@/lib/db";
import { LIVE_MILESTONE } from "./trash";
import type { ScopedUser } from "@/lib/requests/scope";
import { offeredInProjects, templateTaskInput } from "./task-template-input";
import { ProjectError, projectAccess, saveTask, seesMilestone, type Actor } from "./service";

/** The task templates a project offers, in their Setup order. */
export async function projectTaskTemplates() {
  const rows = await db.taskTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  return rows.filter(offeredInProjects);
}

export async function addTasksFromTemplates(
  user: ScopedUser & { name: string },
  projectId: string,
  templateIds: string[],
  milestoneId: string | null,
  zone: string,
): Promise<{ added: number } | { error: string }> {
  const access = await projectAccess(user, projectId);
  if (!access?.tasks.add) return { error: "You cannot add tasks to this project." };
  const ids = [...new Set(templateIds.filter(Boolean))];
  if (!ids.length) return { error: "Select at least one task template." };
  if (ids.length > 20) return { error: "Select at most 20 task templates at a time." };
  const templates = (await db.taskTemplate.findMany({ where: { id: { in: ids } }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] })).filter(offeredInProjects);
  if (!templates.length) return { error: "Those task templates are no longer available." };
  if (milestoneId) {
    const m = await db.projectMilestone.findFirst({ where: { id: milestoneId, projectId, ...LIVE_MILESTONE }, select: { ownerId: true } });
    if (!m || !seesMilestone(access, user.id, m)) return { error: "Choose one of the project's milestones." };
  }
  // Someone who sees only their own milestones or tasks gets tasks they own, so they still see them.
  const ownerId = access.limit ? user.id : null;
  const actor: Actor = { id: user.id, name: user.name, type: "user" };
  const now = new Date();
  let added = 0;
  for (const t of templates) {
    try {
      // Phase 187: the task remembers its template (its page and the List view show it).
      await saveTask(projectId, null, templateTaskInput(t, { now, zone, milestoneId, ownerId }), actor, { templateId: t.id });
      added++;
    } catch (err) {
      if (!(err instanceof ProjectError)) throw err;
      const first = Object.values(err.fieldErrors ?? {})[0]?.[0];
      return { error: `${added ? `${added} task(s) added; then ` : ""}"${t.name}" could not be added: ${first ?? err.message}` };
    }
  }
  return { added };
}
