// Additional fields on records other than requests (problems, changes, releases, assets, CIs,
// projects, contracts, orders, solutions, users, tasks and licences). They reuse the request
// field rules (types, validation, display) from requests/custom-fields; only the definitions differ.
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
export const RECORD_MODULES: { module: RecordFieldModule; label: string; singular: string }[] = [
  { module: "PROBLEM", label: "Problems", singular: "problem" },
  { module: "CHANGE", label: "Changes", singular: "change" },
  { module: "RELEASE", label: "Releases", singular: "release" },
  { module: "ASSET", label: "Assets", singular: "asset" },
  { module: "CI", label: "CIs (by CI type)", singular: "CI" },
  { module: "PROJECT", label: "Projects", singular: "project" },
  { module: "CONTRACT", label: "Contracts", singular: "contract" },
  { module: "PURCHASE", label: "Purchase orders", singular: "purchase order" },
  { module: "SOLUTION", label: "Solutions", singular: "solution" },
  { module: "USER", label: "Users (requesters and technicians)", singular: "user" },
  { module: "TASK", label: "Tasks (on requests, problems, changes and releases)", singular: "task" },
  { module: "LICENSE", label: "Software licences", singular: "licence" },
  { module: "VENDOR", label: "Vendors", singular: "vendor" },
];

/** The submitted CI type or product type the fields were shown for (CI and asset forms). */
export const TYPE_MARKER = `${CUSTOM_PREFIX}__type`;

export async function recordFieldDefs(module: RecordFieldModule, tx: Tx = db): Promise<CustomFieldDef[]> {
  const rows = await tx.recordField.findMany({ where: { module }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] });
  return rows.map((r) => ({ ...r, showInPortal: false }));
}

/** Fields for a CI type: its own and those of the types above it (a Server gets Hardware's). */
export async function ciFieldDefs(ciTypeId: string, tx: Tx = db): Promise<CustomFieldDef[]> {
  const chain: string[] = [];
  let cursor: string | null = ciTypeId;
  for (let i = 0; cursor && i < 10 && !chain.includes(cursor); i++) {
    chain.push(cursor);
    const t: { parentId: string | null } | null = await tx.ciType.findUnique({ where: { id: cursor }, select: { parentId: true } });
    cursor = t?.parentId ?? null;
  }
  const rows = await tx.recordField.findMany({ where: { module: "CI", ciTypeId: { in: chain } }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] });
  return rows.map((r) => ({ ...r, showInPortal: false }));
}

/**
 * Fields for assets of a product type: those for every asset, then the type's own (the
 * reference's parent fields and the type's fields). No type: those for every asset only.
 */
export async function assetFieldDefs(productTypeId: string | null, tx: Tx = db): Promise<CustomFieldDef[]> {
  const rows = await tx.recordField.findMany({
    where: { module: "ASSET", OR: [{ productTypeId: null }, ...(productTypeId ? [{ productTypeId }] : [])] },
    orderBy: [{ productTypeId: { sort: "asc", nulls: "first" } }, { sortOrder: "asc" }, { label: "asc" }],
  });
  return rows.map((r) => ({ ...r, showInPortal: false }));
}

/** The submitted additional-field values, or undefined when the form did not show them. */
export function readRecordFieldInput(formData: FormData): Record<string, unknown> | undefined {
  if (!formData.has(FORM_MARKER)) return undefined;
  const out: Record<string, unknown> = {};
  for (const key of new Set(formData.keys())) {
    if (!key.startsWith(CUSTOM_PREFIX) || key === FORM_MARKER || key === TYPE_MARKER) continue;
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
export async function applyRecordFields(
  tx: Tx,
  module: RecordFieldModule,
  input: Record<string, unknown> | undefined,
  stored: unknown,
  fieldDefs?: CustomFieldDef[],
): Promise<RecordFieldResult | null> {
  if (!input) return null;
  const defs = fieldDefs ?? (await recordFieldDefs(module, tx));
  const before = parseValues(stored);
  const { values, errors } = applyCustomValues(defs, input, { audience: "console", existing: before });
  return { values, changes: diffCustomValues(defs, before, values), errors: Object.keys(errors).length ? errors : null };
}
