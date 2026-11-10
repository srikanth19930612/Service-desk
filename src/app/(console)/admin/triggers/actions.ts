"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { TriggerSchema } from "@/lib/automation/actions";
import { db } from "@/lib/db";
import { dbErrorToState, formToObject, type FormState } from "@/lib/form";
import { unknownCustomFieldError } from "@/lib/requests/criteria-fields";

function parseJson(v: unknown) {
  try {
    return JSON.parse(String(v ?? ""));
  } catch {
    return undefined;
  }
}

export async function saveTrigger(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const raw = formToObject(formData);
  const parsed = TriggerSchema.safeParse({
    name: raw.name,
    description: String(raw.description ?? "") || null,
    kind: String(raw.kind ?? "") || null,
    siteId: String(raw.siteId ?? "") || null,
    onCreate: raw.onCreate === "on",
    onUpdate: raw.onUpdate === "on",
    onDelete: raw.onDelete === "on",
    executeDuring: raw.executeDuring ?? "ANY",
    isActive: raw.isActive === "on",
    sortOrder: Number(raw.sortOrder || 0),
    criteria: parseJson(raw.criteria),
    actionIds: formData.getAll("actionIds").map(String).filter(Boolean),
  });
  if (!parsed.success) {
    const fe = z.flattenError(parsed.error).fieldErrors as Record<string, string[]>;
    if (fe.criteria) fe.criteria = ["Every condition needs a value."];
    return { fieldErrors: fe };
  }
  const unknown = await unknownCustomFieldError(parsed.data.criteria);
  if (unknown) return { fieldErrors: { criteria: [unknown] } };
  const known = await db.customAction.count({ where: { id: { in: parsed.data.actionIds } } });
  if (known !== parsed.data.actionIds.length) return { fieldErrors: { actionIds: ["One of the actions no longer exists."] } };
  try {
    const row = id ? await db.trigger.update({ where: { id }, data: parsed.data }) : await db.trigger.create({ data: parsed.data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "Trigger", entityId: row.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/triggers");
  redirect("/admin/triggers");
}

export async function deleteTrigger(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  await db.trigger.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "Trigger", entityId: id });
  revalidatePath("/admin/triggers");
  redirect("/admin/triggers");
}
