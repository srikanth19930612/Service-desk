"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { recordFieldDefs } from "@/lib/record-fields";
import { taskLayoutFromForm } from "@/lib/tasks/layout";
import { copyTaskLayout, deleteTaskLayout, saveTaskLayout, TaskLayoutError } from "@/lib/tasks/layout-store";
import { createDesignerField, DesignerFieldError } from "@/lib/designer-field";

const PATH = "/admin/task-layouts";

/** `id` null adds a layout (or saves the standard default for the first time). */
export async function saveTaskLayoutAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  try {
    await saveTaskLayout(
      id,
      { name: String(formData.get("name") ?? ""), comments: String(formData.get("comments") ?? ""), isDefault: formData.get("isDefault") === "on" },
      taskLayoutFromForm((name) => (formData.get(name) as string | null) ?? null, (await recordFieldDefs("TASK")).map((f) => f.key)),
      admin.id,
    );
  } catch (err) {
    if (err instanceof TaskLayoutError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  // Every task form may follow it.
  revalidatePath("/", "layout");
  redirect(PATH);
}

/** "Copy" goes back to the list; "Copy and edit" (then=edit) opens the copy. */
export async function copyTaskLayoutAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  let id: string;
  try {
    id = (await copyTaskLayout(String(formData.get("from") ?? ""), String(formData.get("name") ?? ""), admin.id)).id;
  } catch (err) {
    if (err instanceof TaskLayoutError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath(PATH);
  redirect(formData.get("then") === "edit" ? `${PATH}/${id}` : PATH);
}

export async function deleteTaskLayoutAction(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  try {
    await deleteTaskLayout(id, admin.id);
  } catch (err) {
    if (err instanceof TaskLayoutError) return { error: err.message };
    throw err;
  }
  revalidatePath("/", "layout");
  redirect(PATH);
}

/** A new task additional field from a layout page; the page reloads with it as a row. */
export async function addTaskFieldAction(layoutId: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.templates");
  try {
    await createDesignerField("task", { label: String(formData.get("label") ?? ""), type: String(formData.get("type") ?? "TEXT") as never, options: String(formData.get("options") ?? "") }, admin.id);
  } catch (err) {
    if (err instanceof DesignerFieldError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/", "layout");
  redirect(`${PATH}/${layoutId}`);
}

