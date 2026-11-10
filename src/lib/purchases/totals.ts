// Purchase order totals, worked out the way the reference shows them: each line is
// quantity x price plus its own tax; the discount comes off the sub total; sales and
// additional tax are on what is left (sales tax on the shipping too when the order taxes
// shipping); shipping and the adjustment are added last. Pure.

type Num = number | string | { toString(): string } | null | undefined;
const n = (v: Num) => (v === null || v === undefined ? 0 : Number(typeof v === "number" ? v : v.toString())) || 0;
const round2 = (x: number) => Math.round(x * 100) / 100;

export type OrderAmounts = { discountPercent?: Num; shippingCost?: Num; salesTaxPercent?: Num; additionalTaxPercent?: Num; costAdjustment?: Num; taxShipping?: boolean | null };
export type LineAmounts = { quantity: number; unitPrice: Num; taxRate?: Num };

export const lineAmount = (l: LineAmounts) => round2(l.quantity * n(l.unitPrice) * (1 + n(l.taxRate) / 100));

export function orderTotals(lines: LineAmounts[], order: OrderAmounts = {}) {
  const subTotal = round2(lines.reduce((s, l) => s + lineAmount(l), 0));
  const discount = round2((subTotal * n(order.discountPercent)) / 100);
  const net = round2(subTotal - discount);
  const shipping = round2(n(order.shippingCost));
  const salesTax = round2(((net + (order.taxShipping ? shipping : 0)) * n(order.salesTaxPercent)) / 100);
  const additionalTax = round2((net * n(order.additionalTaxPercent)) / 100);
  const adjustment = round2(n(order.costAdjustment));
  return { subTotal, discount, net, shipping, salesTax, additionalTax, adjustment, total: round2(net + shipping + salesTax + additionalTax + adjustment) };
}

/** Invoiced, paid and still owed against an order's total. */
export function paymentState(total: number, invoices: { amount: Num }[], payments: { amount: Num }[]) {
  const invoiced = round2(invoices.reduce((s, i) => s + n(i.amount), 0));
  const paid = round2(payments.reduce((s, p) => s + n(p.amount), 0));
  return { invoiced, paid, owed: round2(Math.max(0, total - paid)) };
}
