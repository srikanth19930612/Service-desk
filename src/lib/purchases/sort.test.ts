// Phase 196: the purchase order list's sorts worked out per order: by name (vendor, owner, requester,
// cost center, GL code) and by total cost, empty values last whichever way, ties newest first.
import { describe, expect, it } from "vitest";
import { PURCHASE_SORTS } from "@/lib/purchases/list";
import { COMPUTED_SORTS, isComputedSort, sortedPurchaseIds, sortValue, type SortRow } from "@/lib/purchases/sort";

const row = (id: string, number: number, over: Partial<SortRow> = {}): SortRow => ({ id, number, ...over });

describe("which sorts are worked out per order", () => {
  it("are the names and the total, each a column of Table settings; status and dates stay with the database", () => {
    expect(COMPUTED_SORTS).toEqual(["vendor", "owner", "requestedBy", "costCenter", "glCode", "total"]);
    for (const k of COMPUTED_SORTS) expect(Object.hasOwn(PURCHASE_SORTS, k)).toBe(true);
    expect(isComputedSort("total")).toBe(true);
    expect(isComputedSort("status")).toBe(false);
    expect(isComputedSort("requiredBy")).toBe(false);
    expect(isComputedSort(undefined)).toBe(false);
  });

  it("read the reference's columns in its words", () => {
    expect(Object.values(PURCHASE_SORTS).map((s) => s.label)).toEqual(
      expect.arrayContaining(["PO #", "Name", "Status", "Vendor", "Requested by", "Owner", "Total cost", "Created date", "Required by"]),
    );
  });
});

describe("an order's value", () => {
  it("is its name, trimmed, or nothing", () => {
    expect(sortValue("vendor", row("a", 1, { vendor: { name: " Acme " } }))).toBe("Acme");
    expect(sortValue("vendor", row("a", 1, { vendor: null }))).toBeNull();
    expect(sortValue("owner", row("a", 1, { owner: { name: "  " } }))).toBeNull();
    expect(sortValue("glCode", row("a", 1, { glCode: { name: "4000" } }))).toBe("4000");
  });

  it("is its total cost as its page works it out", () => {
    const r = row("a", 1, { lines: [{ quantity: 2, unitPrice: "100.00", taxRate: 10 }], discountPercent: 10, shippingCost: 5, costAdjustment: -1 });
    // 220 less 10% is 198, then 5 shipping and -1 adjustment.
    expect(sortValue("total", r)).toBe(202);
    expect(sortValue("total", row("b", 2))).toBe(0);
  });
});

describe("the order", () => {
  const rows = [
    row("none", 5, { vendor: null }),
    row("zeta", 4, { vendor: { name: "zeta" } }),
    row("acme", 3, { vendor: { name: "Acme" } }),
    row("Acme-2", 6, { vendor: { name: "acme" } }),
    row("item10", 2, { vendor: { name: "Item 10" } }),
    row("item9", 1, { vendor: { name: "Item 9" } }),
  ];

  it("goes by name, case aside and numbers in order, ties newest first, no vendor last", () => {
    expect(sortedPurchaseIds("vendor", "asc", rows)).toEqual(["Acme-2", "acme", "item9", "item10", "zeta", "none"]);
  });

  it("keeps orders without a value last the other way too", () => {
    expect(sortedPurchaseIds("vendor", "desc", rows)).toEqual(["zeta", "item10", "item9", "Acme-2", "acme", "none"]);
  });

  it("goes by amount for the total, ties newest first", () => {
    const t = (id: string, number: number, price: number) => row(id, number, { lines: [{ quantity: 1, unitPrice: price }] });
    const totals = [t("small", 1, 10), t("big", 2, 1000), t("mid", 3, 99.5), t("mid-new", 4, 99.5)];
    expect(sortedPurchaseIds("total", "asc", totals)).toEqual(["small", "mid-new", "mid", "big"]);
    expect(sortedPurchaseIds("total", "desc", totals)).toEqual(["big", "mid-new", "mid", "small"]);
  });

  it("is nothing for no orders", () => {
    expect(sortedPurchaseIds("owner", "asc", [])).toEqual([]);
  });
});
