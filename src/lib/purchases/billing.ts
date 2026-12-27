// Invoices and payments against a purchase order (after it is ordered). The amount still
// owed is the order's total cost less what has been paid.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { formatMoney } from "@/lib/money";
import { getSetting } from "@/lib/settings";
import { notifyOrderParties } from "./notices";
import { PurchaseError } from "./service";

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Pick a date." })
  .transform((v) => new Date(`${v}T00:00:00Z`));
const amount = z.coerce.number({ error: "Enter an amount." }).positive({ error: "More than zero." }).max(1_000_000_000_000);

export const InvoiceSchema = z.object({
  number: z.string().trim().min(1, { error: "Enter the invoice number." }).max(80),
  invoiceDate: day,
  dueDate: z
    .string()
    .optional()
    .transform((v) => (v ? new Date(`${v}T00:00:00Z`) : null)),
  amount,
  notes: z.string().trim().max(2000).optional().transform((v) => v || null),
});
export const PaymentSchema = z.object({
  paidAt: day,
  amount,
  invoiceId: z.string().optional().transform((v) => v || null),
  method: z.string().trim().max(80).optional().transform((v) => v || null),
  reference: z.string().trim().max(120).optional().transform((v) => v || null),
  notes: z.string().trim().max(2000).optional().transform((v) => v || null),
});

const BILLABLE = ["ORDERED", "PARTLY_RECEIVED", "RECEIVED", "CLOSED"];

type Actor = { id: string; name: string };

/** Checks the order takes invoices and payments; returns how to show its amounts. */
async function billable(tx: Prisma.TransactionClient, orderId: string) {
  const po = await tx.purchaseOrder.findUnique({ where: { id: orderId, deletedAt: null }, select: { status: true, currency: true } });
  if (!po) throw new PurchaseError("That order no longer exists.");
  if (!BILLABLE.includes(po.status)) throw new PurchaseError("Invoices and payments are recorded once the order is placed with the vendor.");
  const currency = po.currency ?? (await getSetting("operations", tx)).currency;
  return (n: number) => formatMoney(n, currency);
}

const audit = (tx: Prisma.TransactionClient, orderId: string, actorId: string, action: string, detail: string) =>
  tx.auditLog.create({ data: { actorId, actorType: "user", action, entityType: "PurchaseOrder", entityId: orderId, changes: { detail } } });

export async function addInvoice(orderId: string, input: z.input<typeof InvoiceSchema>, actor: Actor) {
  const r = InvoiceSchema.safeParse(input);
  if (!r.success) throw new PurchaseError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  if (r.data.dueDate && r.data.dueDate < r.data.invoiceDate) throw new PurchaseError("Check the highlighted fields.", { dueDate: ["Due before the invoice date."] });
  return db.$transaction(async (tx) => {
    const money = await billable(tx, orderId);
    const row = await tx.purchaseInvoice.create({ data: { orderId, ...r.data, amount: r.data.amount.toFixed(2), createdById: actor.id } });
    await audit(tx, orderId, actor.id, "purchase.invoiced", `Invoice ${row.number}: ${r.data.amount.toFixed(2)}`);
    await notifyOrderParties(tx, orderId, "purchase.invoice.parties", actor, {
      "invoice.number": row.number,
      "invoice.amount": money(r.data.amount),
      "invoice.dueDate": r.data.dueDate ? dayText(r.data.dueDate) : "no due date",
    });
    return row;
  });
}

export async function addPayment(orderId: string, input: z.input<typeof PaymentSchema>, actor: Actor) {
  const r = PaymentSchema.safeParse(input);
  if (!r.success) throw new PurchaseError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return db.$transaction(async (tx) => {
    const money = await billable(tx, orderId);
    if (r.data.invoiceId && !(await tx.purchaseInvoice.findFirst({ where: { id: r.data.invoiceId, orderId }, select: { id: true } }))) {
      throw new PurchaseError("Check the highlighted fields.", { invoiceId: ["Choose an invoice of this order."] });
    }
    const row = await tx.purchasePayment.create({ data: { orderId, ...r.data, amount: r.data.amount.toFixed(2), createdById: actor.id } });
    await audit(tx, orderId, actor.id, "purchase.paid", `Payment ${r.data.amount.toFixed(2)}${r.data.reference ? ` (${r.data.reference})` : ""}`);
    await notifyOrderParties(tx, orderId, "purchase.payment.parties", actor, { "payment.amount": money(r.data.amount), "payment.reference": r.data.reference ? ` (reference ${r.data.reference})` : "" });
    return row;
  });
}

export async function removeBillingEntry(orderId: string, kind: "invoice" | "payment", id: string, actorId: string) {
  await db.$transaction(async (tx) => {
    const done = kind === "invoice" ? await tx.purchaseInvoice.deleteMany({ where: { id, orderId } }) : await tx.purchasePayment.deleteMany({ where: { id, orderId } });
    if (done.count) await audit(tx, orderId, actorId, kind === "invoice" ? "purchase.invoice_removed" : "purchase.payment_removed", id);
  });
}
