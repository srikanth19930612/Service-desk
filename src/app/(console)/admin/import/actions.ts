"use server";

import { revalidatePath } from "next/cache";
import { can, requireAdmin, type CurrentUser } from "@/lib/auth/session";
import { ImportStop, type RowState } from "@/lib/imports/plan";
import { applyWizard, isWizardModule, takesExcel, validateWizard, type WizardModule } from "@/lib/imports/wizard";
import { scopeFor } from "@/lib/permissions";

export type WizardState =
  | {
      error?: string;
      rows?: { line: number; label: string; existing: boolean; errors: string[]; state?: RowState; note?: string }[];
      total?: number;
      done?: { created: number; updated: number; skipped?: number };
      summary?: string[];
      sheet?: string | null;
      unread?: string[];
    }
  | undefined;

/** What an import needs besides the right to import: the right the same change needs on its own page. */
function refusal(user: CurrentUser, mod: WizardModule): string | null {
  if (mod === "customers" && !can(user, "admin.organization", "manage")) return "Your role may not change customers and sites.";
  if (mod === "contracts" && !(can(user, "contracts", "create") && scopeFor(user.grants, "contracts", "edit") === "ALL")) return "Your role may not add and change every contract.";
  return null;
}

const FIRST: Record<RowState, number> = { SKIP: 0, UPDATE: 1, ADD: 2, SAME: 3 };

/** "check" validates and previews; "import" validates again and writes every row or none. */
export async function importWizard(_: WizardState, formData: FormData): Promise<WizardState> {
  const admin = await requireAdmin("admin.data");
  const mod = String(formData.get("module") ?? "");
  if (!isWizardModule(mod)) return { error: "Choose what to import." };
  const no = refusal(admin, mod);
  if (no) return { error: no };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: takesExcel(mod) ? "Choose an Excel or CSV file." : "Choose a CSV file." };
  if (file.size > 5 * 1024 * 1024) return { error: "The file is larger than 5 MB." };
  const source = takesExcel(mod) ? new Uint8Array(await file.arrayBuffer()) : await file.text();
  const { rows, error, summary, sheet, unread } = await validateWizard(mod, source, { actorId: admin.id, fileName: file.name });
  if (error) return { error };
  const about = { summary, sheet, unread };
  const bad = rows.filter((r) => r.errors.length);
  const sorted = (list: typeof rows) => (summary ? [...list].sort((a, b) => FIRST[a.state ?? "SAME"] - FIRST[b.state ?? "SAME"] || a.line - b.line) : list);
  const preview = (list: typeof rows) =>
    sorted(list)
      .slice(0, summary ? 500 : 200)
      .map((r) => ({ line: r.line, label: r.label, existing: r.existing, errors: r.errors, state: r.state, note: r.note }));
  if (formData.get("intent") !== "import" || bad.length) {
    return { ...about, rows: preview(bad.length ? bad : rows), total: rows.length, error: bad.length ? `${bad.length} row(s) need fixing. Nothing was imported.` : undefined };
  }
  if (summary && !rows.some((r) => r.state === "ADD" || r.state === "UPDATE")) return { ...about, rows: preview(rows), total: rows.length, error: "The file changes nothing. Nothing was imported." };
  try {
    const done = await applyWizard(mod, file.name, rows, admin.id);
    revalidatePath("/admin/import-history");
    return { ...about, done, total: rows.length, rows: preview(rows.filter((r) => r.state === "SKIP")) };
  } catch (err) {
    // Something changed since the check: everything is taken back.
    if (err instanceof ImportStop) return { error: `${err.message} Nothing was imported.` };
    throw err;
  }
}
