// Phase 215: a list's additional fields (Setup's record fields of its module) as columns to choose
// and as sort columns in Table settings, as the reference's lists offer them. A field's column and
// sort key is `cf.<key>`, as in custom views. Pure: the pages read the fields (list-fields-store.ts).
import type { ListColumn } from "@/lib/list-columns";
import type { SortColumn, SortDir, SortValue } from "@/lib/list-table";
import { sortedIdsBy } from "@/lib/list-table";
import { formatCustomValue, parseValues } from "@/lib/requests/custom-fields";

/** What a list needs of one additional field. */
export type ListFieldDef = { key: string; label: string; type: string; options: unknown };

export const FIELD_PREFIX = "cf.";
export const fieldColumnKey = (key: string) => `${FIELD_PREFIX}${key}`;
export const isFieldColumnKey = (v: unknown): v is string => typeof v === "string" && v.startsWith(FIELD_PREFIX) && v.length > FIELD_PREFIX.length;

/** The fields as columns of the column chooser, after the list's own, off until picked. */
export const fieldColumns = (defs: ListFieldDef[]): ListColumn[] => defs.map((d) => ({ key: fieldColumnKey(d.key), label: d.label, default: false }));

/** The fields as sort columns of Table settings, after the list's own (worked out per record). */
export function fieldSorts(defs: ListFieldDef[]): Record<string, SortColumn> {
  return Object.fromEntries(defs.map((d) => [fieldColumnKey(d.key), { label: d.label, field: fieldColumnKey(d.key) }]));
}

/** The field a column or sort key names, if it is one of `defs`. */
export function fieldOf(defs: ListFieldDef[], columnKey: string): ListFieldDef | undefined {
  return isFieldColumnKey(columnKey) ? defs.find((d) => d.key === columnKey.slice(FIELD_PREFIX.length)) : undefined;
}

/** A record's value of a field as the record's page shows it ("" when it has none). */
export function fieldText(def: ListFieldDef, customFields: unknown): string {
  return formatCustomValue(def as Parameters<typeof formatCustomValue>[0], parseValues(customFields)[def.key] as Parameters<typeof formatCustomValue>[1]);
}

/**
 * What a record is sorted by: a number field by its number, a date (yyyy-mm-dd) and the rest by the
 * words shown (an option's label, not its key); a ticked box is "Yes"; none: nothing.
 */
export function fieldSortValue(def: ListFieldDef, customFields: unknown): SortValue {
  const raw = parseValues(customFields)[def.key];
  if (def.type === "NUMBER") {
    const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  }
  return fieldText(def, customFields).trim() || null;
}

const byText = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/**
 * Phase 217: items already in memory (a project's tasks) in a field's order: empty last whichever
 * way, ties by `tie` (the tab's own order).
 */
export function sortItemsByField<T extends { customFields: unknown }>(def: ListFieldDef, dir: SortDir, items: T[], tie: (a: T, b: T) => number): T[] {
  const sign = dir === "asc" ? 1 : -1;
  const value = new Map(items.map((i) => [i, fieldSortValue(def, i.customFields)]));
  return [...items].sort((a, b) => {
    const [x, y] = [value.get(a) ?? null, value.get(b) ?? null];
    if (x === null || y === null) return x === y ? tie(a, b) : x === null ? 1 : -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : byText.compare(String(x), String(y));
    return c !== 0 ? sign * c : tie(a, b);
  });
}

/** Records' ids in a field's order: empty last whichever way, ties newest first. */
export function sortedByField(def: ListFieldDef, dir: SortDir, rows: { id: string; number: number; customFields: unknown }[]): string[] {
  return sortedIdsBy(
    rows.map((r) => ({ id: r.id, number: r.number, value: fieldSortValue(def, r.customFields) })),
    dir,
  );
}
