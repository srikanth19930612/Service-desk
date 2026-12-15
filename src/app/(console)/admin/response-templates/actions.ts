"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zIdList, zText, type FormState } from "@/lib/form";

const ResponseTemplateSchema = z.object({
  name: zText(120),
  kind: z.enum(["REPLY", "RESOLUTION", "CHAT"]),
  body: zText(20_000),
  groupIds: zIdList,
  isActive: zCheckbox,
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

export async function saveResponseTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const parsed = parseForm(ResponseTemplateSchema, formData);
  if (!parsed.ok) return parsed.state;
  const data = parsed.data;
  if (data.groupIds.length) {
    const found = await db.technicianGroup.count({ where: { id: { in: data.groupIds } } });
    if (found !== data.groupIds.length) return { fieldErrors: { groupIds: ["Choose groups from the list."] } };
  }
  let rowId: string;
  try {
    rowId = (id ? await db.responseTemplate.update({ where: { id }, data }) : await db.responseTemplate.create({ data })).id;
  } catch (err) {
    return dbErrorToState(err);
  }
  await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "ResponseTemplate", entityId: rowId, changes: { name: data.name, kind: data.kind } });
  revalidatePath("/admin/response-templates");
  redirect("/admin/response-templates");
}

export async function deleteResponseTemplate(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  await db.responseTemplate.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "ResponseTemplate", entityId: id });
  revalidatePath("/admin/response-templates");
  redirect("/admin/response-templates");
}
