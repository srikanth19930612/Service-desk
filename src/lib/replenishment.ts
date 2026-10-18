// Replenishment: consumables at or below their reorder level, and a draft purchase order to
// restock them (one order per vendor; consumables without a vendor share one order).
import type { ScopedUser } from "@/lib/requests/scope";
import { consumableWhereFor } from "@/lib/consumables";
import { db } from "@/lib/db";
import { savePurchase, type PurchaseInput } from "@/lib/purchases/service";

/** How many to order: the set reorder quantity, else enough to reach twice the level. Pure. */
export const suggestedQuantity = (c: { quantity: number; reorderLevel: number; reorderQuantity: number | null }) =>
  Math.max(1, c.reorderQuantity ?? Math.max(c.reorderLevel * 2 - c.quantity, 1));

export async function lowStock(user: ScopedUser) {
  const scope = consumableWhereFor(user, "view");
  if (!scope) return null;
  const rows = await db.consumable.findMany({
    where: { AND: [scope, { isActive: true, reorderLevel: { gt: 0 } }] },
    orderBy: { name: "asc" },
    include: { vendor: { select: { id: true, name: true } }, site: { select: { name: true } } },
  });
  return rows.filter((c) => c.quantity <= c.reorderLevel);
}

/** Draft purchase orders for the chosen consumables; returns the new orders' ids. */
export async function startRestockOrders(user: ScopedUser & { name: string }, consumableIds: string[]) {
  const low = (await lowStock(user)) ?? [];
  const chosen = low.filter((c) => consumableIds.includes(c.id));
  const byVendor = new Map<string, typeof chosen>();
  for (const c of chosen) byVendor.set(c.vendor?.id ?? "", [...(byVendor.get(c.vendor?.id ?? "") ?? []), c]);
  const ids: string[] = [];
  for (const [vendorId, items] of byVendor) {
    const input: PurchaseInput = {
      title: `Restock: ${items.map((c) => c.name).join(", ")}`.slice(0, 200),
      vendorId: vendorId || null,
      notes: "Raised from the replenishment list.",
      lines: items.map((c) => ({ description: c.name, quantity: suggestedQuantity(c), unitPrice: c.unitCost ? Number(c.unitCost) : 0 })),
    };
    ids.push((await savePurchase(null, input, { id: user.id, name: user.name, type: "user" })).id);
  }
  return ids;
}
