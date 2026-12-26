// Phase 490: Setup > Categories. Renames, reorders and switches sub categories and items, and keeps
// the lists an additional field offers for one category. Server only; the actions check the right.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { choicesFor, parseCategoryChoices } from "./category-choices";
import { KEY_PATTERN, parseOptions, type CustomOption } from "./custom-fields";
import { fieldSlug } from "./field-options";

export type ChildRow = { id: string; name: string; sortOrder: number; isActive: boolean; kind?: "INCIDENT" | "SERVICE_REQUEST" | null };
type Errors = Record<string, string[]>;
type Result = { ok: true; changed: number } | { errors: Errors };

const MAX_NAME = 200;
/** An additional field's options: as many as Setup > Additional request fields takes. */
export const MAX_OPTIONS = 100;

/**
 * Saves the rows of one parent's list: the sub categories of a category, or the items of a sub
 * category. Every row must belong to that parent. Nothing is deleted; two rows can swap names.
 */
export async function saveChildren(actorId: string | null, level: "sub" | "item", parentId: string, rows: ChildRow[]): Promise<Result> {
  const errors: Errors = {};
  const names = new Map<string, string>();
  for (const r of rows) {
    const name = r.name.trim();
    if (!name) errors[`name_${r.id}`] = ["Required."];
    else if (name.length > MAX_NAME) errors[`name_${r.id}`] = [`Up to ${MAX_NAME} characters.`];
    else if (names.has(name)) errors[`name_${r.id}`] = ["This name is used twice."];
    else names.set(name, r.id);
  }
  if (Object.keys(errors).length) return { errors };
  return db.$transaction(async (tx) => {
    type Stored = { id: string; name: string; sortOrder: number; isActive: boolean; kind?: "INCIDENT" | "SERVICE_REQUEST" | null };
    const stored: Stored[] = level === "sub" ? await tx.subCategory.findMany({ where: { categoryId: parentId } }) : await tx.item.findMany({ where: { subCategoryId: parentId } });
    const byId = new Map(stored.map((s) => [s.id, s]));
    // A row the page did not have (added meanwhile) may hold the name.
    for (const r of rows) {
      const holder = stored.find((s) => s.name === r.name.trim() && !rows.some((x) => x.id === s.id));
      if (holder) errors[`name_${r.id}`] = ["This value is already in use."];
    }
    if (Object.keys(errors).length) return { errors };
    const changed = rows.flatMap((r) => {
      const was = byId.get(r.id);
      if (!was) return []; // deleted meanwhile, or not this parent's
      const next = { name: r.name.trim(), sortOrder: r.sortOrder, isActive: r.isActive, ...(level === "item" ? { kind: r.kind ?? null } : {}) };
      const same = Object.entries(next).every(([k, v]) => (was as unknown as Record<string, unknown>)[k] === v);
      return same ? [] : [{ was, next }];
    });
    const update = (id: string, data: object) => (level === "sub" ? tx.subCategory.update({ where: { id }, data }) : tx.item.update({ where: { id }, data }));
    // Renamed rows step aside first, so two of them can swap names.
    for (const { was, next } of changed) if (was.name !== next.name) await update(was.id, { name: `~${was.id}` });
    for (const { was, next } of changed) {
      await update(was.id, next);
      await audit({ actorId, action: "update", entityType: level === "sub" ? "SubCategory" : "Item", entityId: was.id, changes: { ...next, ...(was.name !== next.name ? { was: was.name } : {}) } }, tx);
    }
    return { ok: true as const, changed: changed.length };
  });
}

/** The additional pick lists whose choices follow the category, with what each offers for this one. */
export async function followingFields(categoryId: string) {
  const fields = await db.customField.findMany({ where: { isActive: true, type: { in: ["SELECT", "MULTI_SELECT"] } }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] });
  return fields.filter((f) => parseCategoryChoices(f.categoryChoices)).map((f) => ({ id: f.id, key: f.key, label: f.label, choices: choicesFor(f, categoryId).map((o) => o.label) }));
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The options and keys for a list of labels: an option the field has already (whatever the case of
 * its letters) keeps its key; a new one is added after the rest. Pure.
 */
export function withLabels(options: CustomOption[], labels: string[]): { options: CustomOption[]; keys: string[]; error?: string } {
  const all = [...options];
  const keys: string[] = [];
  for (const label of labels.map((l) => l.trim().slice(0, 120)).filter(Boolean)) {
    let option = all.find((o) => sameName(o.label, label));
    if (!option) {
      const base = fieldSlug(label);
      if (!KEY_PATTERN.test(base)) return { options, keys: [], error: `Cannot make a key for "${label}". Add it in Additional request fields as key: Label.` };
      let key = base;
      for (let n = 2; all.some((o) => o.key === key); n++) key = `${base.slice(0, 36)}_${n}`;
      option = { key, label };
      all.push(option);
    }
    if (!keys.includes(option.key)) keys.push(option.key);
  }
  if (all.length > MAX_OPTIONS) return { options, keys: [], error: `A field can hold up to ${MAX_OPTIONS} choices.` };
  return { options: all, keys };
}

/** Keeps what a field offers for one category: one label per line, in order. The field's other categories, and its options, stay. */
export async function saveCategoryChoices(actorId: string | null, fieldId: string, categoryId: string, text: string): Promise<{ ok: true } | { error: string }> {
  return db.$transaction(async (tx) => {
    // Two categories saved at once would each write the whole column: the second waits and reads the first's.
    await tx.$queryRaw`SELECT "id" FROM "CustomField" WHERE "id" = ${fieldId} FOR UPDATE`;
    const field = await tx.customField.findUnique({ where: { id: fieldId } });
    const choices = parseCategoryChoices(field?.categoryChoices);
    if (!field || !choices || !(await tx.category.findUnique({ where: { id: categoryId }, select: { id: true } }))) return { error: "This list no longer exists." };
    const next = withLabels(parseOptions(field.options), text.split(/\r?\n/));
    if (next.error) return { error: next.error };
    await tx.customField.update({ where: { id: fieldId }, data: { options: next.options as Prisma.InputJsonValue, categoryChoices: { ...choices, [categoryId]: next.keys } } });
    await audit({ actorId, action: "update", entityType: "CustomField", entityId: fieldId, changes: { key: field.key, categoryId, choices: next.keys } }, tx);
    return { ok: true as const };
  });
}
