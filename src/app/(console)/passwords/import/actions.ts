"use server";

import { revalidatePath } from "next/cache";
import { MAX_VAULT_FILE_BYTES, previewOf, validateVaultWorkbook, type VaultImportPreview, type VaultImportRow } from "@/lib/vault/import";
import { createMany, differing, LOCKED, unlockedUntil, VaultError } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";

export type VaultImportState =
  | {
      error?: string;
      locked?: boolean;
      /** What of the file was not read, and why. */
      notes?: string[];
      rows?: VaultImportPreview[];
      total?: number;
      /** How many lines would be added, are kept already, are kept with another password, and have a problem. */
      toAdd?: number;
      kept?: number;
      differ?: number;
      bad?: number;
      done?: { added: number; kept: number; changed: number; left: number };
    }
  | undefined;

const PREVIEW_ROWS = 300;
/** A line of a workbook, as the page names it back: which kept logins take the password of the file. */
const lineKey = (r: { sheet?: string; line: number }) => `${r.sheet ?? ""}|${r.line}`;

/**
 * "check" reads the file and shows what would happen; "import" reads it again and adds every line
 * without a problem, all of them or none. The file is held in memory for the length of this call and
 * is never stored; what goes back to the page has no password and no note in it.
 * Phase 512: only the desk's own Excel format. A login already kept with another password is shown as
 * such, and takes the one of the file only when its box is ticked.
 */
export async function importCredentialsAction(_: VaultImportState, formData: FormData): Promise<VaultImportState> {
  const { actor, scope, siteIds, canReveal, mayReveal } = await requireVault("edit");
  if (!(await unlockedUntil(actor))) return { error: LOCKED, locked: true };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file." };
  if (file.size > MAX_VAULT_FILE_BYTES) return { error: "The file is larger than 5 MB. Split it and upload the parts." };
  const { rows, error, notes } = await validateVaultWorkbook(new Uint8Array(await file.arrayBuffer()), siteIds);
  if (error) return { error, notes };
  try {
    // Only for someone who may open passwords anyway: whether two agree says something about one.
    if (canReveal) {
      const given = rows.flatMap((r) => (r.keptId && !r.errors.length && mayReveal(r.input.siteId ?? null) ? [{ id: r.keptId, password: r.input.password }] : []));
      const other = await differing(actor, given, scope);
      for (const r of rows) if (r.keptId && !r.errors.length && other.has(r.keptId)) r.differs = true;
    }
    const bad = rows.filter((r) => r.errors.length);
    const fresh = rows.filter((r) => !r.errors.length && !r.kept && !r.twice);
    const differ = rows.filter((r) => r.differs);
    const kept = rows.filter((r) => !r.errors.length && r.kept && !r.differs).length;
    if (formData.get("intent") !== "import") {
      // What needs a person first: problems, then other passwords, then the rest.
      const order = (r: VaultImportRow) => (r.errors.length ? 0 : r.differs ? 1 : 2);
      const shown = [...rows].sort((a, b) => order(a) - order(b)).slice(0, PREVIEW_ROWS);
      return { rows: shown.map(previewOf), total: rows.length, toAdd: fresh.length, kept, differ: differ.length, bad: bad.length, notes };
    }
    const use = new Set(formData.getAll("use").map(String));
    const changes = differ.filter((r) => use.has(lineKey(r))).map((r) => ({ id: r.keptId!, password: r.input.password }));
    if (!fresh.length && !changes.length) return { rows: bad.slice(0, PREVIEW_ROWS).map(previewOf), total: rows.length, bad: bad.length, notes, error: "There is nothing to add." };
    const added = await createMany(actor, fresh.map((r) => r.input), siteIds, changes);
    revalidatePath("/passwords", "layout");
    return { done: { added, kept: kept + differ.length - changes.length, changed: changes.length, left: bad.length }, rows: bad.slice(0, PREVIEW_ROWS).map(previewOf), bad: bad.length, total: rows.length };
  } catch (err) {
    if (err instanceof VaultError) return { error: err.message, locked: err.reason === "locked", notes };
    throw err;
  }
}
