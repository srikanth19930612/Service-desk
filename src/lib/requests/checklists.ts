// Checklists on requests (from admin-defined templates) and tasks from task templates.
import { db } from "@/lib/db";
import { recordHistory } from "./history";
import { RequestError, type Actor } from "./service";
import { saveTask } from "./service-extras";
import { autoCompleteRequest } from "./auto-complete";

export type ChecklistInput = "TEXT" | "NUMBER" | "RADIO";
export type ChecklistItem = {
  text: string;
  done: boolean;
  doneBy?: string | null;
  doneAt?: string | null;
  /** What the item asks for when ticked (copied from the item library), its choices, and the answer. */
  input?: ChecklistInput;
  options?: string[];
  value?: string | null;
};

const INPUTS = new Set<string>(["TEXT", "NUMBER", "RADIO"]);

export function parseItems(json: unknown): ChecklistItem[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((i) => {
    if (!i || typeof i.text !== "string") return [];
    const item: ChecklistItem = { text: i.text, done: Boolean(i.done), doneBy: i.doneBy ?? null, doneAt: i.doneAt ?? null };
    if (typeof i.input === "string" && INPUTS.has(i.input)) {
      item.input = i.input as ChecklistInput;
      item.options = Array.isArray(i.options) ? i.options.filter((o: unknown): o is string => typeof o === "string") : [];
      item.value = typeof i.value === "string" ? i.value : null;
    }
    return [item];
  });
}

/** The answer to an item's input, checked against its kind; an error message when it does not fit. */
export function checkValue(item: ChecklistItem, raw: string | null | undefined): { value: string } | { error: string } {
  const v = (raw ?? "").trim();
  if (!v) return { error: "Provide a value for this item." };
  if (item.input === "NUMBER") {
    const n = Number(v);
    return Number.isFinite(n) && /^-?\d+(\.\d+)?$/.test(v) ? { value: String(n) } : { error: "Enter a number." };
  }
  if (item.input === "RADIO") return item.options?.includes(v) ? { value: v } : { error: "Choose one of the options." };
  return v.length <= 500 ? { value: v } : { error: "500 characters at most." };
}

/** Lines of text as checklist items: one per line, blanks dropped, at most 100. */
export const itemsFromText = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 100);

/**
 * Adds a checklist to a request, copying its library items as they are now (their inputs and
 * choices too), so later edits to the library leave this request's checklist alone.
 */
export async function addChecklistFromTemplate(requestId: string, templateId: string, actor: Actor) {
  const t = await db.checklistTemplate.findUnique({
    where: { id: templateId },
    include: { entries: { orderBy: { sortOrder: "asc" }, include: { item: true } } },
  });
  if (!t?.isActive) throw new RequestError("That checklist is no longer available.");
  const items: ChecklistItem[] = t.entries.map(({ item }) =>
    item.inputType === "NONE" ? { text: item.name, done: false } : { text: item.name, done: false, input: item.inputType, options: item.options, value: null },
  );
  return db.$transaction(async (tx) => {
    const c = await tx.requestChecklist.create({ data: { requestId, templateId: t.id, name: t.name, items } });
    await recordHistory(tx, requestId, actor, "checklist.added", { name: t.name, items: items.length });
    return c;
  });
}

/**
 * Ticks or unticks one item; records who did it. An item with an input needs a fitting value
 * before it can be ticked (as in the reference); the value stays when it is unticked. Guarded
 * against edits racing on the JSON.
 */
export async function setChecklistItem(requestId: string, checklistId: string, index: number, done: boolean, actor: Actor, value?: string | null) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "RequestChecklist" WHERE id = ${checklistId} FOR UPDATE`;
    const c = await tx.requestChecklist.findFirst({ where: { id: checklistId, requestId } });
    if (!c) throw new RequestError("That checklist no longer exists.");
    const items = parseItems(c.items);
    const item = items[index];
    if (!item) throw new RequestError("That item no longer exists.");
    let answer = item.value ?? null;
    if (done && item.input) {
      const checked = checkValue(item, value ?? item.value);
      if ("error" in checked) throw new RequestError(checked.error, { value: [checked.error] });
      answer = checked.value;
    }
    if (item.done === done && answer === (item.value ?? null)) return;
    items[index] = { ...item, done, doneBy: done ? actor.name : null, doneAt: done ? new Date().toISOString() : null, ...(item.input ? { value: answer } : {}) };
    await tx.requestChecklist.update({ where: { id: c.id }, data: { items } });
    await recordHistory(tx, requestId, actor, done ? "checklist.done" : "checklist.undone", { name: c.name, item: item.text, ...(done && item.input ? { value: answer } : {}) });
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
      templateId: t.id,
    },
    actor,
  );
}
