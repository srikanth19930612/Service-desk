"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zOptionalText, zText, type FormState } from "@/lib/form";
import { TEMPLATE_FIELDS } from "@/lib/problems/templates";
import { itemsFromText } from "@/lib/requests/checklists";

const Schema = z.object({
  name: zText(120),
  description: zOptionalText(500),
  tasks: z
    .string()
    .optional()
    .transform((v) => itemsFromText(v ?? "").map((title) => ({ title: title.slice(0, 250) }))),
  isActive: zCheckbox,
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  /** The life cycle problems made from this template follow. */
  lifeCycleId: z
    .string()
    .optional()
    .transform((v) => v || null),
});

/** Defaults come from fields named d_<field>; blanks are left out. */
function readDefaults(formData: FormData) {
  const out: Record<string, string> = {};
  for (const key of TEMPLATE_FIELDS) {
    const v = String(formData.get(`d_${key}`) ?? "").trim();
    if (v) out[key] = v.slice(0, key === "description" ? 50_000 : 2000);
  }
  return out;
}

export async function saveProblemTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const parsed = parseForm(Schema, formData);
  if (!parsed.ok) return parsed.state;
  const data = { ...parsed.data, defaults: readDefaults(formData) };
  if (data.lifeCycleId && !(await db.problemLifeCycle.findUnique({ where: { id: data.lifeCycleId }, select: { id: true } }))) return { fieldErrors: { lifeCycleId: ["Choose a life cycle."] } };
  try {
    const row = id ? await db.problemTemplate.update({ where: { id }, data }) : await db.problemTemplate.create({ data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "ProblemTemplate", entityId: row.id, changes: { name: data.name } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/problem-templates");
  redirect("/admin/problem-templates");
}

export async function deleteProblemTemplate(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  // Problems made from it keep their values; their template link is cleared.
  await db.problemTemplate.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "ProblemTemplate", entityId: id });
  revalidatePath("/admin/problem-templates");
  redirect("/admin/problem-templates");
}
