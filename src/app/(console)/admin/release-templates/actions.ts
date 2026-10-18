"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zOptionalText, zText, type FormState } from "@/lib/form";
import { readReleaseTemplateTasks, RELEASE_TEMPLATE_FIELDS } from "@/lib/releases/templates";

const Schema = z.object({
  name: zText(120),
  description: zOptionalText(500),
  isActive: zCheckbox,
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

export async function saveReleaseTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const parsed = parseForm(Schema, formData);
  if (!parsed.ok) return parsed.state;
  const tasks = readReleaseTemplateTasks(String(formData.get("tasks") ?? ""));
  if (tasks.error) return { fieldErrors: { tasks: [tasks.error] } };
  const defaults: Record<string, string> = {};
  for (const key of RELEASE_TEMPLATE_FIELDS) {
    const v = String(formData.get(`d_${key}`) ?? "").trim();
    if (v) defaults[key] = v.slice(0, key.endsWith("Id") ? 100 : 20_000);
  }
  const data = { ...parsed.data, defaults, tasks: tasks.tasks };
  try {
    const row = id ? await db.releaseTemplate.update({ where: { id }, data }) : await db.releaseTemplate.create({ data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "ReleaseTemplate", entityId: row.id, changes: { name: data.name } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/release-templates");
  redirect("/admin/release-templates");
}

export async function deleteReleaseTemplate(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  // Releases made from it keep their details; their template link is cleared.
  await db.releaseTemplate.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "ReleaseTemplate", entityId: id });
  revalidatePath("/admin/release-templates");
  redirect("/admin/release-templates");
}
