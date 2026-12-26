"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { saveCategoryChoices, saveChildren } from "@/lib/requests/category-admin";
import { dbErrorToState, parseForm, zCheckbox, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";

const CategorySchema = z.object({
  name: zText(),
  description: zOptionalText(),
  defaultGroupId: zOptionalId,
  defaultTechnicianId: zOptionalId,
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  isActive: zCheckbox,
});
const ChildSchema = z.object({ name: zText(), description: zOptionalText() });
const KINDS = ["INCIDENT", "SERVICE_REQUEST"] as const;
const ItemSchema = ChildSchema.extend({ kind: z.enum(["", ...KINDS]).optional().transform((v) => v || null) });

/** Phase 490: a new row goes to the end of its list (0, by name, while the list has no order). */
const lastOrder = (rows: { sortOrder: number }[]) => (rows.some((r) => r.sortOrder) ? Math.max(...rows.map((r) => r.sortOrder)) + 1 : 0);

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
    const sortOrder = lastOrder(await db.subCategory.findMany({ where: { categoryId }, select: { sortOrder: true } }));
    const sub = await db.subCategory.create({ data: { ...parsed.data, categoryId, sortOrder } });
    await audit({ actorId: admin.id, action: "create", entityType: "SubCategory", entityId: sub.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(`/admin/categories/${categoryId}`);
  return { ok: true, message: "Sub category added." };
}

export async function addItem(categoryId: string, subCategoryId: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const parsed = parseForm(ItemSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    const sortOrder = lastOrder(await db.item.findMany({ where: { subCategoryId }, select: { sortOrder: true } }));
    const item = await db.item.create({ data: { ...parsed.data, subCategoryId, sortOrder } });
    await audit({ actorId: admin.id, action: "create", entityType: "Item", entityId: item.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(`/admin/categories/${categoryId}`);
  return { ok: true, message: "Item added." };
}

/** Phase 490: the names, order and switches of a category's sub categories, or of a sub category's items (and what they are offered on). */
export async function saveList(categoryId: string, level: "sub" | "item", parentId: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const get = (name: string) => String(formData.get(name) ?? "");
  const rows = formData.getAll("row").map((v) => {
    const id = String(v);
    const order = Number(get(`order_${id}`));
    const kind = get(`kind_${id}`);
    return {
      id,
      name: get(`name_${id}`),
      sortOrder: Number.isInteger(order) && order >= 0 && order <= 9999 ? order : 0,
      isActive: get(`active_${id}`) === "on",
      kind: KINDS.find((k) => k === kind) ?? null,
    };
  });
  let result: Awaited<ReturnType<typeof saveChildren>>;
  try {
    result = await saveChildren(admin.id, level, parentId, rows);
  } catch (err) {
    return dbErrorToState(err);
  }
  if ("errors" in result) return { error: "Check the highlighted names.", fieldErrors: result.errors };
  revalidatePath(`/admin/categories/${categoryId}`);
  return { ok: true, message: "Saved." };
}

/** Phase 490: what an additional field (a make) offers for this category. */
export async function saveFieldChoices(categoryId: string, fieldId: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const result = await saveCategoryChoices(admin.id, fieldId, categoryId, String(formData.get("choices") ?? "").slice(0, 20_000));
  if ("error" in result) return { fieldErrors: { choices: [result.error] } };
  revalidatePath(`/admin/categories/${categoryId}`);
  revalidatePath("/admin/custom-fields");
  return { ok: true, message: "Saved." };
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
