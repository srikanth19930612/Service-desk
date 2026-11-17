// Phase 226: custom view conditions on numbers worked out per record rather than stored (a purchase
// order's totals, from its lines). Each such condition becomes the records it matches, worked out
// with the same function the record's page shows, before the list filters. Server only.
import { db } from "@/lib/db";
import { orderTotals } from "@/lib/purchases/totals";
import { numberMatches, type Condition, type FieldCatalogue } from "@/lib/record-criteria";
import type { WorkedMatches } from "@/lib/record-criteria-where";

/** The worked-out values a catalogue can name (`worked`), and the total each one reads. */
export const PURCHASE_TOTALS = {
  "purchase.subTotal": "subTotal",
  "purchase.discount": "discount",
  "purchase.net": "net",
  "purchase.salesTax": "salesTax",
  "purchase.additionalTax": "additionalTax",
  "purchase.total": "total",
} as const;
type PurchaseTotal = keyof typeof PURCHASE_TOTALS;
const isPurchaseTotal = (v: string): v is PurchaseTotal => Object.hasOwn(PURCHASE_TOTALS, v);

/** Every order's totals (the trash's too: the list's own filter keeps or leaves them out). */
async function purchaseTotals() {
  const orders = await db.purchaseOrder.findMany({
    select: { id: true, discountPercent: true, shippingCost: true, taxShipping: true, salesTaxPercent: true, additionalTaxPercent: true, costAdjustment: true, lines: { select: { quantity: true, unitPrice: true, taxRate: true } } },
  });
  return orders.map((o) => ({ id: o.id, totals: orderTotals(o.lines, o) }));
}

/**
 * The records each worked-out condition matches, for `criteriaWhere`. The totals are read once for all
 * of a view's conditions on them.
 */
export async function workedMatches(conditions: Condition[], fields: FieldCatalogue): Promise<WorkedMatches> {
  const found = new Map<Condition, string[]>();
  let totals: Awaited<ReturnType<typeof purchaseTotals>> | undefined;
  for (const c of conditions) {
    const field = Object.hasOwn(fields, c.field) ? fields[c.field] : undefined;
    if (field?.kind !== "worked" || !isPurchaseTotal(field.worked)) continue;
    totals ??= await purchaseTotals();
    const key = PURCHASE_TOTALS[field.worked];
    const values = Array.isArray(c.value) ? c.value : c.value ? [c.value] : [];
    found.set(
      c,
      totals.filter((t) => numberMatches(t.totals[key], c.operator, values)).map((t) => t.id),
    );
  }
  return (c) => found.get(c);
}
