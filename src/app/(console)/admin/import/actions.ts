"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { applyWizard, isWizardModule, validateWizard } from "@/lib/imports/wizard";

export type WizardState =
  | { error?: string; rows?: { line: number; label: string; existing: boolean; errors: string[] }[]; total?: number; done?: { created: number; updated: number } }
  | undefined;

/** "check" validates and previews; "import" validates again and writes every row or none. */
export async function importWizard(_: WizardState, formData: FormData): Promise<WizardState> {
  const admin = await requireAdmin("admin.data");
  const mod = String(formData.get("module") ?? "");
  if (!isWizardModule(mod)) return { error: "Choose what to import." };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > 5 * 1024 * 1024) return { error: "The file is larger than 5 MB." };
  const { rows, error } = await validateWizard(mod, await file.text(), { actorId: admin.id, fileName: file.name });
  if (error) return { error };
  const bad = rows.filter((r) => r.errors.length);
  const preview = (list: typeof rows) => list.slice(0, 200).map((r) => ({ line: r.line, label: r.label, existing: r.existing, errors: r.errors }));
  if (formData.get("intent") !== "import" || bad.length) {
    return { rows: preview(bad.length ? bad : rows), total: rows.length, error: bad.length ? `${bad.length} row(s) need fixing. Nothing was imported.` : undefined };
  }
  const done = await applyWizard(mod, file.name, rows, admin.id);
  revalidatePath("/admin/import-history");
  return { done, total: rows.length };
}
