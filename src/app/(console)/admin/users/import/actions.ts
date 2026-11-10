"use server";

import { recordImportRun } from "@/lib/imports/wizard";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { applyUserImport, validateUserImport, type UserImportRow } from "@/lib/users/import";

export type UserImportState =
  | { error?: string; rows?: { line: number; name: string; email: string; existing: boolean; errors: string[] }[]; total?: number; done?: { created: number; updated: number } }
  | undefined;

/** "check" validates and previews; "import" validates again and writes every row or none. */
export async function importUsers(_: UserImportState, formData: FormData): Promise<UserImportState> {
  const admin = await requireAdmin("admin.users");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > 5 * 1024 * 1024) return { error: "The file is larger than 5 MB." };
  const { rows, error } = await validateUserImport(await file.text());
  if (error) return { error };
  const preview = (list: UserImportRow[]) => list.slice(0, 200).map((r) => ({ line: r.line, name: r.name, email: r.email, existing: Boolean(r.existingId), errors: r.errors }));
  const bad = rows.filter((r) => r.errors.length);
  if (formData.get("intent") !== "import" || bad.length) {
    return { rows: preview(bad.length ? bad : rows), total: rows.length, error: bad.length ? `${bad.length} row(s) need fixing. Nothing was imported.` : undefined };
  }
  const done = await applyUserImport(rows, admin.id, { invite: formData.get("invite") === "on" });
  await recordImportRun("users", file.name, rows.length, done.created, done.updated, admin.id);
  revalidatePath("/admin/users");
  return { done, total: rows.length };
}
