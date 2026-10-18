// Additional fields on problems, changes, releases and assets. They reuse the request field
// rules (types, validation, display) from requests/custom-fields; only the definitions differ.
//
// Values are applied only when a form that showed the fields was submitted (it carries the
// FORM_MARKER input). Section saves, stage moves and automation (maintenance, goods receipt,
// imports, records raised from other records) pass nothing, so stored values stay as they are
// and mandatory fields never block them.
import type { Prisma, RecordFieldModule } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { applyCustomValues, CUSTOM_PREFIX, diffCustomValues, parseValues, type CustomFieldDef, type CustomValues } from "@/lib/requests/custom-fields";

type Tx = Prisma.TransactionClient | typeof db;

export const FORM_MARKER = `${CUSTOM_PREFIX}__form`;
export const RECORD_MODULES: { module: RecordFieldModule; label: string; path: string }[] = [
  { module: "PROBLEM", label: "Problems", path: "problem" },
  { module: "CHANGE", label: "Changes", path: "change" },
  { module: "RELEASE", label: "Releases", path: "release" },
  { module: "ASSET", label: "Assets", path: "asset" },
];

export async function recordFieldDefs(module: RecordFieldModule, tx: Tx = db): Promise<CustomFieldDef[]> {
  const rows = await tx.recordField.findMany({ where: { module }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] });
  return rows.map((r) => ({ ...r, showInPortal: false }));
}

/** The submitted additional-field values, or undefined when the form did not show them. */
export function readRecordFieldInput(formData: FormData): Record<string, unknown> | undefined {
  if (!formData.has(FORM_MARKER)) return undefined;
  const out: Record<string, unknown> = {};
  for (const key of new Set(formData.keys())) {
    if (!key.startsWith(CUSTOM_PREFIX) || key === FORM_MARKER) continue;
    const all = formData.getAll(key).map(String);
    out[key.slice(CUSTOM_PREFIX.length)] = all.length > 1 ? all : all[0];
  }
  return out;
}

export type RecordFieldResult = { values: CustomValues; changes: ReturnType<typeof diffCustomValues>; errors: Record<string, string[]> | null };

/**
 * New values and history entries for one record. With no input (not from the form), the
 * stored values are returned unchanged.
 */
export async function applyRecordFields(tx: Tx, module: RecordFieldModule, input: Record<string, unknown> | undefined, stored: unknown): Promise<RecordFieldResult | null> {
  if (!input) return null;
  const defs = await recordFieldDefs(module, tx);
  const before = parseValues(stored);
  const { values, errors } = applyCustomValues(defs, input, { audience: "console", existing: before });
  return { values, changes: diffCustomValues(defs, before, values), errors: Object.keys(errors).length ? errors : null };
}
