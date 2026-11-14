// Table settings of the change, release, problem and project lists (the reference's Table Settings): how many rows a
// page shows and which column sorts them. Pure; the lists keep both in the address.

export const PAGE_SIZES = [10, 25, 50, 75, 100] as const;

/** A rows-per-page value from the address, or `fallback` when it is not one of PAGE_SIZES. */
export function pageSizeOf(raw: unknown, fallback = 25): number {
  const n = typeof raw === "string" && /^\d{1,3}$/.test(raw) ? Number(raw) : NaN;
  return (PAGE_SIZES as readonly number[]).includes(n) ? n : fallback;
}

export type SortDir = "asc" | "desc";
export const sortDirOf = (raw: unknown): SortDir | null => (raw === "asc" || raw === "desc" ? raw : null);

/** A sortable column: the record field it sorts on, and whether that field can be empty. */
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
  const by = column.nullable ? { [column.field]: { sort: dir, nulls: "last" } } : { [column.field]: dir };
  return column.field === "number" ? [by] : [by, { number: "desc" }];
}
