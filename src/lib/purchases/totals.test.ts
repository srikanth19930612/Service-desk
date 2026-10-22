import { describe, expect, it } from "vitest";
import { lineAmount, orderTotals, paymentState } from "./totals";

describe("purchase order totals", () => {
  it("adds line tax, takes the discount off, then taxes, shipping and adjustment", () => {
    // The reference's sample: 150 phones at 3,000 with 5% tax, shipping 23, adjustment 25.
    expect(lineAmount({ quantity: 150, unitPrice: 3000, taxRate: 5 })).toBe(472500);
    expect(orderTotals([{ quantity: 150, unitPrice: 3000, taxRate: 5 }], { shippingCost: 23, costAdjustment: 25 })).toMatchObject({ subTotal: 472500, net: 472500, total: 472548 });
    const t = orderTotals([{ quantity: 2, unitPrice: "100.00" }, { quantity: 1, unitPrice: 50, taxRate: 10 }], { discountPercent: 10, salesTaxPercent: 5, additionalTaxPercent: 1, shippingCost: 20, costAdjustment: -5 });
    // 200 + 55 = 255; -25.50 = 229.50; +11.48 sales +2.30 additional +20 -5
    expect(t).toEqual({ subTotal: 255, discount: 25.5, net: 229.5, shipping: 20, salesTax: 11.48, additionalTax: 2.3, adjustment: -5, total: 258.28 });
    expect(orderTotals([]).total).toBe(0);
  });

  it("taxes the shipping with the sales tax when the order says so, never the additional tax", () => {
    const amounts = { salesTaxPercent: 10, additionalTaxPercent: 2, shippingCost: 50 };
    const plain = orderTotals([{ quantity: 1, unitPrice: 200 }], amounts);
    const taxed = orderTotals([{ quantity: 1, unitPrice: 200 }], { ...amounts, taxShipping: true });
    expect(plain).toMatchObject({ salesTax: 20, additionalTax: 4, total: 274 });
    expect(taxed).toMatchObject({ salesTax: 25, additionalTax: 4, total: 279 });
  });

  it("works out what is still owed", () => {
    expect(paymentState(100, [{ amount: 60 }, { amount: "40" }], [{ amount: 30 }])).toEqual({ invoiced: 100, paid: 30, owed: 70 });
    expect(paymentState(100, [], [{ amount: 120 }]).owed).toBe(0);
  });
});
