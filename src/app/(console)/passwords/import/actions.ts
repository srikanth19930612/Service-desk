"use server";

import { revalidatePath } from "next/cache";
import { MAX_VAULT_FILE_BYTES, NOT_UTF8, previewOf, validateVaultImport, vaultFileText, type VaultImportPreview } from "@/lib/vault/import";
import { createMany, LOCKED, unlockedUntil, VaultError } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";

export type VaultImportState =
  | { error?: string; locked?: boolean; rows?: VaultImportPreview[]; total?: number; toAdd?: number; kept?: number; done?: { added: number; kept: number } }
  | undefined;

const PREVIEW_ROWS = 200;

/**
 * "check" reads the file and shows what would happen; "import" reads it again and adds every new
 * login or none. The file is held in memory for the length of this call and is never stored; what
 * goes back to the page has no password and no note in it.
 */
export async function importCredentialsAction(_: VaultImportState, formData: FormData): Promise<VaultImportState> {
  const { actor, siteIds } = await requireVault("edit");
  if (!(await unlockedUntil(actor))) return { error: LOCKED, locked: true };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > MAX_VAULT_FILE_BYTES) return { error: "The file is larger than 2 MB. Split it and import the parts." };
  const text = vaultFileText(await file.arrayBuffer());
  if (text === null) return { error: NOT_UTF8 };
  const { rows, error } = await validateVaultImport(text, siteIds);
  if (error) return { error };
  const bad = rows.filter((r) => r.errors.length);
  const fresh = rows.filter((r) => !r.kept);
  const kept = rows.length - fresh.length;
  if (bad.length) return { rows: bad.slice(0, PREVIEW_ROWS).map(previewOf), total: rows.length, error: `${bad.length} row(s) need fixing. Nothing was added.` };
  if (formData.get("intent") !== "import") return { rows: rows.slice(0, PREVIEW_ROWS).map(previewOf), total: rows.length, toAdd: fresh.length, kept };
  try {
    const added = await createMany(actor, fresh.map((r) => r.input), siteIds);
    revalidatePath("/passwords", "layout");
    return { done: { added, kept }, total: rows.length };
  } catch (err) {
    if (err instanceof VaultError) return { error: err.message, locked: err.reason === "locked" };
    throw err;
  }
}