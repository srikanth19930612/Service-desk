"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, type FormState } from "@/lib/form";

const ItemSchema = z.object({
  label: z.string().trim().min(1, { error: "Enter a label." }).max(100),
  actionId: z.string().min(1, { error: "Pick an action." }),
  sortOrder: z.number().int().min(0),
});

export async function addMenuItem(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const parsed = ItemSchema.safeParse({ label: formData.get("label"), actionId: formData.get("actionId"), sortOrder: Number(formData.get("sortOrder") || 0) });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  try {
    const row = await db.customMenuItem.create({ data: parsed.data });
    await audit({ actorId: admin.id, action: "create", entityType: "CustomMenuItem", entityId: row.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/custom-menu");
  return { ok: true, message: "Added." };
}

export async function toggleMenuItem(id: string): Promise<FormState> {
  await requireAdmin("admin.automation");
  const row = await db.customMenuItem.findUniqueOrThrow({ where: { id } });
  await db.customMenuItem.update({ where: { id }, data: { isActive: !row.isActive } });
  revalidatePath("/admin/custom-menu");
  return { ok: true };
}

export async function deleteMenuItem(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  await db.customMenuItem.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "CustomMenuItem", entityId: id });
  revalidatePath("/admin/custom-menu");
  return { ok: true };
}
