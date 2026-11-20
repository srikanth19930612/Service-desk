"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, type FormState } from "@/lib/form";
import { readGlobalGroup } from "@/lib/automation/global-variables";
import { saveGlobalGroup as save } from "@/lib/automation/global-variables-data";

/** Phase 246: saves a group of global variables (new without an id). The values never go to the audit log. */
export async function saveGlobalGroup(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const others = await db.globalVariableGroup.findMany({ where: id ? { id: { not: id } } : {}, select: { name: true } });
  const read = readGlobalGroup(
    {
      name: String(formData.get("name") ?? ""),
      description: String(formData.get("description") ?? ""),
      names: formData.getAll("varName").map(String),
      values: formData.getAll("varValue").map(String),
    },
    others.map((o) => o.name),
  );
  if ("fieldErrors" in read) return { fieldErrors: read.fieldErrors };
  try {
    const row = await save(id, read.group);
    await audit({
      actorId: admin.id,
      action: id ? "update" : "create",
      entityType: "GlobalVariableGroup",
      entityId: row.id,
      changes: { name: read.group.name, description: read.group.description, variables: read.group.variables.map((v) => v.name) },
    });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/global-variables");
  redirect("/admin/global-variables");
}

export async function deleteGlobalGroup(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const row = await db.globalVariableGroup.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "GlobalVariableGroup", entityId: id, changes: { name: row.name } });
  revalidatePath("/admin/global-variables");
  return { ok: true, message: `Deleted ${row.name}.` };
}
