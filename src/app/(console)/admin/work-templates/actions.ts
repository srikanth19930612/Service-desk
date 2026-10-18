"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";
import { itemsFromText } from "@/lib/requests/checklists";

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
  if (parsed.data.items.length === 0) return { fieldErrors: { items: ["Add at least one item."] } };
  try {
    const row = id ? await db.checklistTemplate.update({ where: { id }, data: parsed.data }) : await db.checklistTemplate.create({ data: parsed.data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "ChecklistTemplate", entityId: row.id, changes: { name: parsed.data.name } });
  } catch (err) {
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
});

export async function saveTaskTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const parsed = parseForm(TaskTemplateSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    const row = id ? await db.taskTemplate.update({ where: { id }, data: parsed.data }) : await db.taskTemplate.create({ data: parsed.data });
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
