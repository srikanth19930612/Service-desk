// Phase 198: a problem's, change's or release's "Add task from template", as the reference has it:
// tasks made from the ticked task templates, each through the record's own task save (its checks,
// the owner's notice, notices and history), remembering its template. Server only; which templates
// are offered and the task each makes are in template-tasks.ts.
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { ownerPathFor } from "./access";
import { addTask, WorkError, type WorkActor } from "./items";
import { MAX_TEMPLATES_AT_ONCE, offeredForWork, workTemplateInput, type WorkTemplateKind } from "./template-tasks";

const KINDS: readonly WorkTemplateKind[] = ["problem", "change", "release"];
export const isWorkTemplateKind = (v: unknown): v is WorkTemplateKind => typeof v === "string" && (KINDS as readonly string[]).includes(v);

/** Whether the record is in the trash (it takes no new tasks there; its page is the trash's). */
async function inTrash(kind: WorkTemplateKind, id: string) {
  const select = { isDeleted: true } as const;
  const row =
    kind === "problem"
      ? await db.problem.findUnique({ where: { id }, select })
      : kind === "change"
        ? await db.change.findUnique({ where: { id }, select })
        : await db.release.findUnique({ where: { id }, select });
  return !row || row.isDeleted;
}

/** The task templates a kind of record offers, in their Setup order. */
export async function workTaskTemplates(kind: WorkTemplateKind) {
  const rows = await db.taskTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  return rows.filter(offeredForWork(kind));
}

/**
 * Adds a task for each ticked template the record offers, for someone who may add its tasks (as its
 * Tasks tab's form: the record's edit rights, a change's or release's stage roles too, and not once
 * it is completed). Stops at the first a task save refuses, saying how many went in before it.
 */
export async function addWorkTasksFromTemplates(user: CurrentUser, kind: WorkTemplateKind, id: string, templateIds: string[]): Promise<{ added: number; path: string } | { error: string }> {
  if (!isWorkTemplateKind(kind)) return { error: "Tasks cannot be added here." };
  const path = await ownerPathFor(user, { kind, id });
  if (!path || (await inTrash(kind, id))) return { error: "You cannot add tasks to this record." };
  const ids = [...new Set(templateIds.filter(Boolean))];
  if (!ids.length) return { error: "Select at least one task template." };
  if (ids.length > MAX_TEMPLATES_AT_ONCE) return { error: `Select at most ${MAX_TEMPLATES_AT_ONCE} task templates at a time.` };
  const templates = (await db.taskTemplate.findMany({ where: { id: { in: ids } }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] })).filter(offeredForWork(kind));
  if (!templates.length) return { error: "Those task templates are no longer available." };
  const actor: WorkActor = { id: user.id, name: user.name, type: "user" };
  const now = new Date();
  let added = 0;
  for (const t of templates) {
    try {
      await addTask({ kind, id }, workTemplateInput(t, now), actor, { templateId: t.id });
      added++;
    } catch (err) {
      if (!(err instanceof WorkError)) throw err;
      const first = Object.values(err.fieldErrors ?? {})[0]?.[0];
      return { error: `${added ? `${added} task(s) added; then ` : ""}"${t.name}" could not be added: ${first ?? err.message}` };
    }
  }
  return { added, path };
}
