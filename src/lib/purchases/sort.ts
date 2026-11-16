// Phase 196: the purchase order list's sorts that are worked out per order rather than by the
// database, as the reference's Table Settings offer them: by vendor, owner or requester (by name),
// by the order's cost center or GL code (standing in for the reference's item-level ones), and by
// total cost (worked out from the lines, discount, taxes, shipping and adjustment, totals.ts). The
// database cannot put orders without a vendor or owner last both ways, and the total is not stored.
// Pure.
import { orderTotals, type LineAmounts, type OrderAmounts } from "./totals";

export const COMPUTED_SORTS = ["vendor", "owner", "requestedBy", "costCenter", "glCode", "total"] as const;
export type ComputedSort = (typeof COMPUTED_SORTS)[number];
export const isComputedSort = (v: unknown): v is ComputedSort => typeof v === "string" && (COMPUTED_SORTS as readonly string[]).includes(v);

/** Orders a computed sort looks through at most (the matching orders, newest first). */
export const SORT_CANDIDATES = 5000;

type Named = { name: string } | null | undefined;
export type SortRow = OrderAmounts & {
  id: string;
  number: number;
  vendor?: Named;
  owner?: Named;
  requestedBy?: Named;
  costCenter?: Named;
  glCode?: Named;
  lines?: LineAmounts[];
};

/** What an order is sorted by: a name (null when it has none) or its total. */
export function sortValue(key: ComputedSort, row: SortRow): string | number | null {
  if (key === "total") return orderTotals(row.lines ?? [], row).total;
  return row[key]?.name?.trim() || null;
}

const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/**
 * The orders' ids in the chosen order: names alphabetically (case and accents aside, numbers in
 * order), totals by amount; orders without a value last whichever way; ties by PO number, newest
 * first, so a row keeps its place from page to page.
 */
export function sortedPurchaseIds(key: ComputedSort, dir: "asc" | "desc", rows: SortRow[]): string[] {
  const sign = dir === "asc" ? 1 : -1;
  return rows
    .map((r) => ({ id: r.id, number: r.number, value: sortValue(key, r) }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) return a.value === b.value ? b.number - a.number : a.value === null ? 1 : -1;
      const c = typeof a.value === "number" && typeof b.value === "number" ? a.value - b.value : byName.compare(String(a.value), String(b.value));
      return c !== 0 ? sign * c : b.number - a.number;
    })
    .map((r) => r.id);
}
