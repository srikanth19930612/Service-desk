"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { readTemplateTasks, TEMPLATE_DEFAULT_KEYS, templateWorkflowError } from "@/lib/changes/templates";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, type FormState } from "@/lib/form";

const TemplateSchema = z.object({
  name: z.string().trim().min(1, { error: "Required." }).max(120),
  description: z.string().trim().max(1000).optional().transform((v) => v || null),
  changeTypeId: z.string().optional().transform((v) => v || null),
  workflowId: z.string().optional().transform((v) => v || null),
  preApproved: z.boolean(),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(9999),
});

export async function saveChangeTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const raw = formToObject(formData);
  const str = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : "");
  const parsed = TemplateSchema.safeParse({
    name: str("name"),
    description: str("description"),
    changeTypeId: str("changeTypeId"),
    workflowId: str("workflowId"),
    preApproved: raw.preApproved === "on",
    isActive: raw.isActive === "on",
    sortOrder: Number(raw.sortOrder || 0),
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  const data = parsed.data;

  const workflow = data.workflowId ? await db.changeWorkflow.findUnique({ where: { id: data.workflowId } }) : null;
  // Phase 295: the workflow the template already has may stay once switched off; a new pick must be active.
  const held = id ? (await db.changeTemplate.findUnique({ where: { id }, select: { workflowId: true } }))?.workflowId : null;
  if (data.workflowId && !workflow?.isActive && !(workflow && data.workflowId === held)) return { fieldErrors: { workflowId: ["Choose an active workflow."] } };
  // The control behind standard changes: skipping CAB evaluation needs an explicit pre-approval.
  const wfError = templateWorkflowError(data.preApproved, workflow?.stages ?? null);
  if (wfError) return { fieldErrors: { [data.preApproved && !workflow ? "workflowId" : "preApproved"]: [wfError] } };

  const tasks = readTemplateTasks(str("tasks"), workflow?.stages ?? null);
  if (tasks.error) return { fieldErrors: { tasks: [tasks.error] } };
  const defaults: Record<string, string> = {};
  for (const k of TEMPLATE_DEFAULT_KEYS) {
    const v = str(`default_${k}`).trim();
    if (v) defaults[k] = v.slice(0, k.endsWith("Id") ? 100 : 20_000);
  }

  try {
    const row = id
      ? await db.changeTemplate.update({ where: { id }, data: { ...data, defaults, tasks: tasks.tasks } })
      : await db.changeTemplate.create({ data: { ...data, defaults, tasks: tasks.tasks } });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "ChangeTemplate", entityId: row.id, changes: { ...data, defaults, tasks: tasks.tasks } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/change-templates");
  redirect("/admin/change-templates");
}

export async function deleteChangeTemplate(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  // Changes keep their history; their link to the template is cleared.
  await db.changeTemplate.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "ChangeTemplate", entityId: id });
  revalidatePath("/admin/change-templates");
  redirect("/admin/change-templates");
}
