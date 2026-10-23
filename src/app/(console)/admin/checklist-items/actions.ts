"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { ChecklistItemError, deleteChecklistItem, importChecklistItems, ItemSchema, saveChecklistItem } from "@/lib/checklist-items";
import { parseForm, type FormState } from "@/lib/form";

export async function saveItemAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const parsed = parseForm(ItemSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    await saveChecklistItem(id, parsed.data, admin.id);
  } catch (err) {
    if (err instanceof ChecklistItemError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/admin/checklist-items");
  revalidatePath("/admin/work-templates");
  if (id) redirect("/admin/checklist-items");
  return { ok: true, message: "Item added." };
}

export async function deleteItemAction(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  await deleteChecklistItem(id, admin.id);
  revalidatePath("/admin/checklist-items");
  revalidatePath("/admin/work-templates");
  redirect("/admin/checklist-items");
}

export async function importItemsAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > 1024 * 1024) return { error: "The file is larger than 1 MB." };
  try {
    const { created, skipped, errors } = await importChecklistItems(await file.text(), admin.id);
    revalidatePath("/admin/checklist-items");
    const summary = `Imported ${created} item${created === 1 ? "" : "s"}${skipped ? `, ${skipped} already in the library` : ""}.`;
    return errors.length ? { error: `${summary} ${errors.slice(0, 5).join(" ")}${errors.length > 5 ? ` And ${errors.length - 5} more.` : ""}` } : { ok: true, message: summary };
  } catch (err) {
    if (err instanceof ChecklistItemError) return { error: err.message };
    throw err;
  }
}
