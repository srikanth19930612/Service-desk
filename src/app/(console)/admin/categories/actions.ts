"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";

const CategorySchema = z.object({
  name: zText(),
  description: zOptionalText(),
  defaultGroupId: zOptionalId,
  defaultTechnicianId: zOptionalId,
  isActive: zCheckbox,
});
const ChildSchema = z.object({ name: zText(), description: zOptionalText() });

export async function saveCategory(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const parsed = parseForm(CategorySchema, formData);
  if (!parsed.ok) return parsed.state;
  let savedId = id;
  try {
    const c = id ? await db.category.update({ where: { id }, data: parsed.data }) : await db.category.create({ data: parsed.data });
    savedId = c.id;
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "Category", entityId: c.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/categories");
  if (!id) redirect(`/admin/categories/${savedId}`);
  return { ok: true };
}

export async function deleteCategory(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const used = await db.request.count({ where: { categoryId: id } });
  if (used) return { error: `Used by ${used} request(s). Mark it inactive instead.` };
  await db.category.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "Category", entityId: id });
  revalidatePath("/admin/categories");
  redirect("/admin/categories");
}

export async function addSubCategory(categoryId: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const parsed = parseForm(ChildSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    const sub = await db.subCategory.create({ data: { ...parsed.data, categoryId } });
    await audit({ actorId: admin.id, action: "create", entityType: "SubCategory", entityId: sub.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(`/admin/categories/${categoryId}`);
  return { ok: true, message: "Sub category added." };
}

export async function addItem(categoryId: string, subCategoryId: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const parsed = parseForm(ChildSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    const item = await db.item.create({ data: { ...parsed.data, subCategoryId } });
    await audit({ actorId: admin.id, action: "create", entityType: "Item", entityId: item.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(`/admin/categories/${categoryId}`);
  return { ok: true, message: "Item added." };
}

export async function toggleChild(categoryId: string, kind: "sub" | "item", id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  if (kind === "sub") {
    const row = await db.subCategory.findUniqueOrThrow({ where: { id } });
    await db.subCategory.update({ where: { id }, data: { isActive: !row.isActive } });
  } else {
    const row = await db.item.findUniqueOrThrow({ where: { id } });
    await db.item.update({ where: { id }, data: { isActive: !row.isActive } });
  }
  await audit({ actorId: admin.id, action: "toggle", entityType: kind === "sub" ? "SubCategory" : "Item", entityId: id });
  revalidatePath(`/admin/categories/${categoryId}`);
  return undefined;
}

export async function deleteChild(categoryId: string, kind: "sub" | "item", id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const used = await db.request.count({ where: kind === "sub" ? { subCategoryId: id } : { itemId: id } });
  if (used) return { error: `Used by ${used} request(s). Deactivate it instead.` };
  if (kind === "sub") await db.subCategory.delete({ where: { id } });
  else await db.item.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: kind === "sub" ? "SubCategory" : "Item", entityId: id });
  revalidatePath(`/admin/categories/${categoryId}`);
  return undefined;
}
