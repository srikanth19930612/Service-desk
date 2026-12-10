// Table settings of the change, release, problem and project lists (the reference's Table Settings): how many rows a
// page shows and which column sorts them. Pure; the lists keep both in the address.

export const PAGE_SIZES = [10, 25, 50, 75, 100] as const;

/**
 * A rows-per-page value from the address, or `fallback` when it is not one of the list's choices
 * (PAGE_SIZES; Phase 356: the portal's request list has its own, with its 20).
 */
export function pageSizeOf(raw: unknown, fallback = 25, sizes: readonly number[] = PAGE_SIZES): number {
  const n = typeof raw === "string" && /^\d{1,3}$/.test(raw) ? Number(raw) : NaN;
  return sizes.includes(n) ? n : fallback;
}

export type SortDir = "asc" | "desc";
export const sortDirOf = (raw: unknown): SortDir | null => (raw === "asc" || raw === "desc" ? raw : null);

/**
 * A sortable column: the record field it sorts on, and whether that field can be empty. A dotted
 * field ("status.name", Phase 208) sorts on a field of a record it always has.
 */
export type SortColumn = { label: string; field: string; nullable?: boolean };

/** A sort key from the address, kept to the list's own columns. */
export function sortKeyOf<T extends Record<string, SortColumn>>(sorts: T, raw: unknown): keyof T | null {
  return typeof raw === "string" && Object.hasOwn(sorts, raw) ? (raw as keyof T) : null;
}

/**
 * The order for a chosen column: empty values last whichever way, then the record number
 * (newest first), so rows that tie keep their place from page to page.
 */
export function orderFor(column: SortColumn, dir: SortDir): Record<string, unknown>[] {
  const leaf = column.nullable ? { sort: dir, nulls: "last" } : dir;
  const by = column.field
    .split(".")
    .reduceRight<unknown>((inner, key) => ({ [key]: inner }), leaf) as Record<string, unknown>;
  return column.field === "number" ? [by] : [by, { number: "desc" }];
}

/** A value a list is sorted by when it is worked out per record (Phase 208): text, a number, or none. */
export type SortValue = string | number | null;

const byText = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/**
 * Phase 208: records' ids in the order of their worked-out values: text alphabetically (case and
 * accents aside, numbers in order), numbers by size; records without a value last whichever way;
 * ties by record number, newest first, so a row keeps its place from page to page (as Phase 196's
 * purchase order sorts).
 */
export function sortedIdsBy(rows: { id: string; number: number; value: SortValue }[], dir: SortDir): string[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows]
    .sort((a, b) => {
      if (a.value === null || b.value === null) return a.value === b.value ? b.number - a.number : a.value === null ? 1 : -1;
      const c = typeof a.value === "number" && typeof b.value === "number" ? a.value - b.value : byText.compare(String(a.value), String(b.value));
      return c !== 0 ? sign * c : b.number - a.number;
    })
    .map((r) => r.id);
}

/** Rows read by id, put back in the order of `ids` (a page of a sort worked out per record). */
export function inIdOrder<T extends { id: string }>(ids: string[], rows: T[]): T[] {
  const at = new Map(ids.map((id, i) => [id, i]));
  return [...rows].sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
}
