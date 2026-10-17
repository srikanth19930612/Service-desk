"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, type FormState } from "@/lib/form";
import { TEMPLATE_FIELDS, type FieldConfig } from "@/lib/requests/form-fields";

const TemplateSchema = z.object({
  name: z.string().trim().min(1, { error: "Required." }).max(200),
  description: z.string().trim().max(2000).nullable(),
  kind: z.enum(["INCIDENT", "SERVICE_REQUEST"]),
  isDefault: z.boolean(),
  showToRequester: z.boolean(),
  isActive: z.boolean(),
});

export async function saveTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const raw = formToObject(formData);
  const parsed = TemplateSchema.safeParse({
    name: raw.name,
    description: String(raw.description ?? "") || null,
    kind: raw.kind,
    isDefault: raw.isDefault === "on",
    showToRequester: raw.showToRequester === "on",
    isActive: raw.isActive === "on",
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };

  const defaults: Record<string, string> = {};
  const fieldConfig: FieldConfig = {};
  for (const f of TEMPLATE_FIELDS) {
    const v = raw[`default_${f.key}`];
    if (typeof v === "string" && v.trim()) defaults[f.key] = v.trim();
    const hidden = raw[`hide_${f.key}`] === "on";
    const required = raw[`req_${f.key}`] === "on";
    if (hidden || required) fieldConfig[f.key] = { hidden, required };
  }
  const subject = String(raw.default_subject ?? "").trim();
  if (subject) defaults.subject = subject;

  // Hidden + required only works with a default value.
  const errors: Record<string, string[]> = {};
  for (const [key, c] of Object.entries(fieldConfig)) {
    if (c.hidden && c.required && !defaults[key]) errors[`req_${key}`] = ["A hidden required field needs a default value."];
  }
  if (Object.keys(errors).length) return { error: "A hidden field can only be required when it has a default value.", fieldErrors: errors };

  try {
    const t = await db.$transaction(async (tx) => {
      if (parsed.data.isDefault) await tx.requestTemplate.updateMany({ where: { kind: parsed.data.kind }, data: { isDefault: false } });
      const data = { ...parsed.data, defaults, fieldConfig };
      return id ? tx.requestTemplate.update({ where: { id }, data }) : tx.requestTemplate.create({ data });
    });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "RequestTemplate", entityId: t.id, changes: { ...parsed.data, defaults, fieldConfig } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/templates");
  redirect("/admin/templates");
}

export async function deleteTemplate(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const t = await db.requestTemplate.findUnique({ where: { id } });
  if (t?.isDefault) return { error: "Choose another default template first." };
  await db.requestTemplate.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "RequestTemplate", entityId: id });
  revalidatePath("/admin/templates");
  redirect("/admin/templates");
}
