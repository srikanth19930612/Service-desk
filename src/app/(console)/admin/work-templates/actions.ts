"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";
import { ChecklistItemError, resolveItemNames, setTemplateItems } from "@/lib/checklist-items";
import { itemsFromText } from "@/lib/requests/checklists";
import { readTaskFields, TASK_TEMPLATE_MODULES, TaskFieldsSchema } from "@/lib/tasks/fields";

const ChecklistSchema = z.object({
  name: zText(120),
  description: zOptionalText(500),
  items: z.string().optional().transform((v) => itemsFromText(v ?? "")),
  isActive: zCheckbox,
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

export async function saveChecklistTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const parsed = parseForm(ChecklistSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { items, ...fields } = parsed.data;
  // The lines name library items (new names become items); "Add existing items" appends more.
  const picked = formData.getAll("addItem").map(String).filter(Boolean);
  const pickedNames = picked.length ? (await db.checklistItemDef.findMany({ where: { id: { in: picked } }, select: { name: true } })).map((i) => i.name) : [];
  if (items.length + pickedNames.length === 0) return { fieldErrors: { items: ["Add at least one item."] } };
  try {
    const itemIds = await resolveItemNames([...items, ...pickedNames]);
    const row = id ? await db.checklistTemplate.update({ where: { id }, data: fields }) : await db.checklistTemplate.create({ data: fields });
    await setTemplateItems(row.id, itemIds);
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "ChecklistTemplate", entityId: row.id, changes: { name: fields.name, items: itemIds.length } });
  } catch (err) {
    if (err instanceof ChecklistItemError) return { error: err.message, fieldErrors: err.fieldErrors };
    return dbErrorToState(err);
  }
  revalidatePath("/admin/work-templates");
  redirect("/admin/work-templates");
}

export async function deleteChecklistTemplate(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  // Checklists already on requests keep their items.
  await db.checklistTemplate.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "ChecklistTemplate", entityId: id });
  revalidatePath("/admin/work-templates");
  redirect("/admin/work-templates");
}

const TaskTemplateSchema = z.object({
  name: zText(120),
  title: zText(250),
  description: zOptionalText(5000),
  taskTypeId: zOptionalId,
  groupId: zOptionalId,
  /** The task layout its tasks' forms use (none: the default one). */
  layoutId: zOptionalId,
  dueInHours: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 24 * 365) {
        ctx.addIssue({ code: "custom", message: "A whole number of hours, 1 or more." });
        return z.NEVER;
      }
      return n;
    }),
  isActive: zCheckbox,
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  /** Modules the template is offered in; none ticked: all of them. */
  modules: z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.enum(TASK_TEMPLATE_MODULES)).max(6)),
});

export async function saveTaskTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const parsed = parseForm(TaskTemplateSchema, formData);
  if (!parsed.ok) return parsed.state;
  // The shared task fields (priority, effort, cost, notify before start) come through the task field reader.
  const extra = TaskFieldsSchema.pick({ priorityId: true, estimatedMinutes: true, additionalCost: true, notifyBeforeMinutes: true }).safeParse(readTaskFields(formData));
  if (!extra.success) return { fieldErrors: z.flattenError(extra.error).fieldErrors as Record<string, string[]> };
  const data = { ...parsed.data, ...extra.data };
  try {
    const row = id ? await db.taskTemplate.update({ where: { id }, data }) : await db.taskTemplate.create({ data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "TaskTemplate", entityId: row.id, changes: { name: parsed.data.name } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/work-templates");
  redirect("/admin/work-templates");
}

export async function deleteTaskTemplate(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  await db.taskTemplate.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "TaskTemplate", entityId: id });
  revalidatePath("/admin/work-templates");
  redirect("/admin/work-templates");
}
