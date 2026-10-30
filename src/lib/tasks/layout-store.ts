// Task layouts in the database: the default one, each template's, saving and deleting. Until a
// default is saved, the standard arrangement (DEFAULT_TASK_LAYOUT) is the default.
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { copyLayoutName, DEFAULT_TASK_LAYOUT, parseTaskLayout, type TaskLayoutShape } from "./layout";

type Tx = Prisma.TransactionClient | typeof db;

export const STANDARD_LAYOUT_NAME = "Default task layout";

export class TaskLayoutError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/** The default layout's arrangement. */
export async function defaultTaskLayout(tx: Tx = db): Promise<TaskLayoutShape> {
  const row = await tx.taskLayout.findFirst({ where: { isDefault: true }, select: { sections: true } });
  return parseTaskLayout(row?.sections) ?? DEFAULT_TASK_LAYOUT;
}

/** The layout a task's form uses: its template's, else the default one. */
export async function taskLayoutFor(task: { templateId?: string | null } | null, tx: Tx = db): Promise<TaskLayoutShape> {
  if (task?.templateId) {
    const t = await tx.taskTemplate.findUnique({ where: { id: task.templateId }, select: { layout: { select: { sections: true } } } });
    const own = parseTaskLayout(t?.layout?.sections);
    if (own) return own;
  }
  return defaultTaskLayout(tx);
}

/** For a list of tasks: each one's layout (its template's, else the default). */
export async function taskLayoutsFor(tasks: { id: string; templateId?: string | null }[], tx: Tx = db) {
  const fallback = await defaultTaskLayout(tx);
  const ids = [...new Set(tasks.map((t) => t.templateId).filter((x): x is string => Boolean(x)))];
  const templates = ids.length ? await tx.taskTemplate.findMany({ where: { id: { in: ids } }, select: { id: true, layout: { select: { sections: true } } } }) : [];
  const byTemplate = new Map(templates.map((t) => [t.id, parseTaskLayout(t.layout?.sections)]));
  return { fallback, of: (task: { templateId?: string | null }) => (task.templateId && byTemplate.get(task.templateId)) || fallback };
}

const Input = z.object({
  name: z.string().trim().min(1, { error: "Enter a name." }).max(100),
  comments: z.string().trim().max(500).nullish(),
  isDefault: z.boolean().default(false),
});

/**
 * Adds or changes a layout. Making one the default takes it from the other; the default stays
 * the default (choose another to move it).
 */
export async function saveTaskLayout(id: string | null, input: z.input<typeof Input>, layout: TaskLayoutShape, actorId: string) {
  const parsed = Input.safeParse(input);
  if (!parsed.success) throw new TaskLayoutError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const { name, comments, isDefault } = parsed.data;
  const sections = parseTaskLayout(layout)!.sections as unknown as Prisma.InputJsonValue;
  try {
    const row = await db.$transaction(async (tx) => {
      const current = id ? await tx.taskLayout.findUnique({ where: { id } }) : null;
      if (id && !current) throw new TaskLayoutError("That layout no longer exists.");
      // Until a default is saved the standard arrangement is the default; a new layout never takes it over.
      const makeDefault = isDefault || Boolean(current?.isDefault);
      if (makeDefault) await tx.taskLayout.updateMany({ where: { isDefault: true, ...(id ? { NOT: { id } } : {}) }, data: { isDefault: false } });
      const data = { name, comments: comments || null, isDefault: makeDefault, sections: { sections } as unknown as Prisma.InputJsonValue };
      return id ? tx.taskLayout.update({ where: { id }, data }) : tx.taskLayout.create({ data });
    });
    await audit({ actorId, action: id ? "update" : "create", entityType: "TaskLayout", entityId: row.id, changes: { name, isDefault: row.isDefault } });
    return row;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new TaskLayoutError("A layout with that name exists.", { name: ["A layout with that name exists."] });
    throw err;
  }
}

/**
 * Copies a layout (a saved one by id, or "standard" for the built-in arrangement) as a new one
 * that is not the default. A blank name becomes "<source> copy".
 */
export async function copyTaskLayout(sourceId: string, name: string, actorId: string) {
  const source = sourceId === "standard" ? null : await db.taskLayout.findUnique({ where: { id: sourceId } });
  if (sourceId !== "standard" && !source) throw new TaskLayoutError("That layout no longer exists.", { from: ["That layout no longer exists."] });
  const sections = (parseTaskLayout(source?.sections) ?? DEFAULT_TASK_LAYOUT).sections as unknown as Prisma.InputJsonValue;
  let copyAs = name.trim().slice(0, 100);
  if (!copyAs) {
    const taken = (await db.taskLayout.findMany({ select: { name: true } })).map((r) => r.name);
    copyAs = copyLayoutName(source?.name ?? STANDARD_LAYOUT_NAME, taken);
  }
  try {
    const row = await db.taskLayout.create({ data: { name: copyAs, comments: source?.comments ?? null, isDefault: false, sections: { sections } as unknown as Prisma.InputJsonValue } });
    await audit({ actorId, action: "create", entityType: "TaskLayout", entityId: row.id, changes: { name: copyAs, copiedFrom: source?.name ?? STANDARD_LAYOUT_NAME } });
    return row;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new TaskLayoutError("A layout with that name exists.", { name: ["A layout with that name exists."] });
    throw err;
  }
}

/** Deletes a layout; its templates go back to the default. The default cannot be deleted. */
export async function deleteTaskLayout(id: string, actorId: string) {
  const row = await db.taskLayout.findUnique({ where: { id } });
  if (!row) return;
  if (row.isDefault) throw new TaskLayoutError("The default layout cannot be deleted. Make another one the default first.");
  await db.taskLayout.delete({ where: { id } });
  await audit({ actorId, action: "delete", entityType: "TaskLayout", entityId: id, changes: { name: row.name } });
}

/** The layouts with how many templates use each, the default first. */
export async function listTaskLayouts() {
  const rows = await db.taskLayout.findMany({ orderBy: [{ isDefault: "desc" }, { name: "asc" }], include: { _count: { select: { templates: true } } } });
  return rows;
}
