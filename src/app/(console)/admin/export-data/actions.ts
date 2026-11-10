"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { deleteExport, ExportError, runExport } from "@/lib/data-export";
import type { FormState } from "@/lib/form";

export async function exportDataAction(_: FormState, formData: FormData): Promise<FormState> {
  // Exported with the admin's own access to each module.
  const user = await requireAdmin("admin.data");
  try {
    const job = await runExport(user, {
      modules: formData.getAll("modules").map(String),
      from: String(formData.get("from") ?? ""),
      to: String(formData.get("to") ?? ""),
      format: formData.get("format") === "XLSX" ? "XLSX" : "CSV",
    });
    revalidatePath("/admin/export-data");
    return { ok: true, message: `Export ready: ${job.fileName}.` };
  } catch (err) {
    revalidatePath("/admin/export-data");
    if (err instanceof ExportError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
}

export async function deleteExportAction(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  await deleteExport(id, admin.id);
  revalidatePath("/admin/export-data");
  return { ok: true };
}
