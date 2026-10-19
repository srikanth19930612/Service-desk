// Checklists on requests (from admin-defined templates) and tasks from task templates.
import { db } from "@/lib/db";
import { recordHistory } from "./history";
import { RequestError, type Actor } from "./service";
import { saveTask } from "./service-extras";
import { autoCompleteRequest } from "./auto-complete";

export type ChecklistItem = { text: string; done: boolean; doneBy?: string | null; doneAt?: string | null };

export function parseItems(json: unknown): ChecklistItem[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((i) => (i && typeof i.text === "string" ? [{ text: i.text, done: Boolean(i.done), doneBy: i.doneBy ?? null, doneAt: i.doneAt ?? null }] : []));
}

/** Lines of text as checklist items: one per line, blanks dropped, at most 100. */
export const itemsFromText = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 100);

export async function addChecklistFromTemplate(requestId: string, templateId: string, actor: Actor) {
  const t = await db.checklistTemplate.findUnique({ where: { id: templateId } });
  if (!t?.isActive) throw new RequestError("That checklist is no longer available.");
  return db.$transaction(async (tx) => {
    const c = await tx.requestChecklist.create({
      data: { requestId, templateId: t.id, name: t.name, items: t.items.map((text) => ({ text, done: false })) },
    });
    await recordHistory(tx, requestId, actor, "checklist.added", { name: t.name, items: t.items.length });
    return c;
  });
}

/** Ticks or unticks one item; records who did it. Guarded against edits racing on the JSON. */
export async function setChecklistItem(requestId: string, checklistId: string, index: number, done: boolean, actor: Actor) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "RequestChecklist" WHERE id = ${checklistId} FOR UPDATE`;
    const c = await tx.requestChecklist.findFirst({ where: { id: checklistId, requestId } });
    if (!c) throw new RequestError("That checklist no longer exists.");
    const items = parseItems(c.items);
    if (!items[index]) throw new RequestError("That item no longer exists.");
    if (items[index].done === done) return;
    items[index] = { ...items[index], done, doneBy: done ? actor.name : null, doneAt: done ? new Date().toISOString() : null };
    await tx.requestChecklist.update({ where: { id: c.id }, data: { items } });
    await recordHistory(tx, requestId, actor, done ? "checklist.done" : "checklist.undone", { name: c.name, item: items[index].text });
  });
  // Closure rule: a completed checklist may complete the request.
  if (done) await autoCompleteRequest(requestId);
}

export async function removeChecklist(requestId: string, checklistId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const c = await tx.requestChecklist.findFirst({ where: { id: checklistId, requestId } });
    if (!c) return;
    await tx.requestChecklist.delete({ where: { id: c.id } });
    await recordHistory(tx, requestId, actor, "checklist.removed", { name: c.name });
  });
}

/** Adds a task to the request from a task template (due date counted from now). */
export async function addTaskFromTemplate(requestId: string, templateId: string, actor: Actor) {
  const t = await db.taskTemplate.findUnique({ where: { id: templateId } });
  if (!t?.isActive) throw new RequestError("That task template is no longer available.");
  return saveTask(
    requestId,
    null,
    {
      title: t.title,
      description: t.description,
      groupId: t.groupId,
      taskTypeId: t.taskTypeId,
      priorityId: t.priorityId,
      estimatedMinutes: t.estimatedMinutes,
      additionalCost: t.additionalCost,
      notifyBeforeMinutes: t.notifyBeforeMinutes,
      ownerId: null,
      dueAt: t.dueInHours ? new Date(Date.now() + t.dueInHours * 3_600_000) : null,
    },
    actor,
  );
}
