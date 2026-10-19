"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, type FormState } from "@/lib/form";
import { CriteriaSchema } from "@/lib/requests/criteria";
import { unknownCustomFieldError } from "@/lib/requests/criteria-fields";
import { FormRuleActionsSchema } from "@/lib/requests/form-rules";
import { isModuleRuleField, MODULE_CRITERIA_FIELDS, type ModuleKey } from "@/lib/form-rule-modules";

const FormRuleSchema = z.object({
  name: z.string().trim().min(1, { error: "Required." }).max(120),
  module: z.enum(["REQUEST", "PROBLEM", "CHANGE", "RELEASE"]),
  moduleTemplateId: z.string().nullable(),
  onCreate: z.boolean(),
  onEdit: z.boolean(),
  scope: z.enum(["ALL", "INCIDENT", "SERVICE_REQUEST"]),
  templateId: z.string().nullable(),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(9999),
  conditions: CriteriaSchema,
  actions: FormRuleActionsSchema,
});

function parseJson(v: unknown) {
  try {
    return JSON.parse(String(v ?? ""));
  } catch {
    return undefined;
  }
}

export async function saveFormRule(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const raw = formToObject(formData);
  const mod = (["REQUEST", "PROBLEM", "CHANGE", "RELEASE"] as const).find((m) => m === raw.module) ?? "REQUEST";
  const parsed = FormRuleSchema.safeParse({
    name: raw.name,
    module: mod,
    moduleTemplateId: mod === "REQUEST" ? null : String(raw.moduleTemplateId ?? "") || null,
    onCreate: mod === "REQUEST" ? true : raw.onCreate === "on",
    onEdit: mod === "REQUEST" ? true : raw.onEdit === "on",
    scope: raw.scope ?? "ALL",
    templateId: String(raw.templateId ?? "") || null,
    isActive: raw.isActive === "on",
    sortOrder: Number(raw.sortOrder || 0),
    conditions: parseJson(raw.conditions),
    actions: parseJson(raw.actions),
  });
  if (!parsed.success) {
    const fe = z.flattenError(parsed.error).fieldErrors as Record<string, string[]>;
    if (fe.conditions) fe.conditions = ["Every condition needs a value."];
    if (fe.actions && !fe.actions[0]?.startsWith("Add")) fe.actions = ["Every action needs a field, and every fill-in a value."];
    return { fieldErrors: fe };
  }
  const data = parsed.data;
  if (data.module !== "REQUEST") return saveModuleRule(id, admin.id, data);
  const unknownFr = await unknownCustomFieldError(data.conditions);
  if (unknownFr) return { fieldErrors: { conditions: [unknownFr] } };
  if (data.templateId) {
    const t = await db.requestTemplate.findUnique({ where: { id: data.templateId }, select: { kind: true } });
    if (!t) return { fieldErrors: { templateId: ["Choose a template from the list."] } };
    if (data.scope !== "ALL" && data.scope !== t.kind) return { fieldErrors: { templateId: ["This template is for the other kind of request."] } };
  }
  const keys = new Set((await db.customField.findMany({ select: { key: true } })).map((f) => `cf.${f.key}`));
  if (data.actions.some((a) => a.field.startsWith("cf.") && !keys.has(a.field))) {
    return { fieldErrors: { actions: ["An action names an additional field that does not exist."] } };
  }
  try {
    const row = id ? await db.formRule.update({ where: { id }, data }) : await db.formRule.create({ data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "FormRule", entityId: row.id, changes: data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/form-rules");
  redirect("/admin/form-rules");
}

export async function deleteFormRule(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  await db.formRule.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "FormRule", entityId: id });
  revalidatePath("/admin/form-rules");
  redirect("/admin/form-rules");
}

/** Problem, change and release rules: module fields, the module's templates and its additional fields. */
async function saveModuleRule(id: string | null, adminId: string, data: z.infer<typeof FormRuleSchema>): Promise<FormState> {
  const mod = data.module as ModuleKey;
  if (!data.onCreate && !data.onEdit) return { fieldErrors: { onCreate: ["Run it on the new form, the edit form, or both."] } };
  if (data.moduleTemplateId) {
    const found =
      mod === "PROBLEM"
        ? await db.problemTemplate.findUnique({ where: { id: data.moduleTemplateId }, select: { id: true } })
        : mod === "CHANGE"
          ? await db.changeTemplate.findUnique({ where: { id: data.moduleTemplateId }, select: { id: true } })
          : await db.releaseTemplate.findUnique({ where: { id: data.moduleTemplateId }, select: { id: true } });
    if (!found) return { fieldErrors: { moduleTemplateId: ["Choose a template from the list."] } };
  }
  if (data.actions.some((a) => !isModuleRuleField(mod, a.field))) return { fieldErrors: { actions: ["An action names a field this form does not have."] } };
  const keys = new Set((await db.recordField.findMany({ where: { module: mod }, select: { key: true } })).map((f) => `cf.${f.key}`));
  if (data.actions.some((a) => a.field.startsWith("cf.") && !keys.has(a.field))) return { fieldErrors: { actions: ["An action names an additional field that does not exist."] } };
  if (data.conditions.conditions.some((c) => !MODULE_CRITERIA_FIELDS[mod].includes(c.field as never))) return { fieldErrors: { conditions: ["A condition tests a field this form does not have."] } };
  const row = { ...data, scope: "ALL" as const, templateId: null };
  try {
    const saved = id ? await db.formRule.update({ where: { id }, data: row }) : await db.formRule.create({ data: row });
    await audit({ actorId: adminId, action: id ? "update" : "create", entityType: "FormRule", entityId: saved.id, changes: row });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/form-rules");
  redirect(`/admin/form-rules?module=${mod}`);
}
