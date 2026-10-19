"use server";

import { addInvoice, addPayment, removeBillingEntry } from "@/lib/purchases/billing";
import { readRecordFieldInput } from "@/lib/record-fields";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import {
  cancelPurchase,
  closePurchase,
  decidePurchase,
  markOrdered,
  PurchaseError,
  purchaseWhereFor,
  receiveGoods,
  savePurchase,
  submitPurchase,
  PURCHASE_LINE_ROWS,
  type Actor,
  type PurchaseInput,
} from "@/lib/purchases/service";

const actorOf = (u: CurrentUser): Actor => ({ id: u.id, name: u.name, type: "user" });
function fail(err: unknown): FormState {
  if (err instanceof PurchaseError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

async function guard(user: CurrentUser, id: string, action: string) {
  const scope = purchaseWhereFor(user, action);
  return scope ? db.purchaseOrder.findFirst({ where: { AND: [scope, { id }] }, select: { id: true } }) : null;
}

export async function savePurchaseAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (id) {
    // Requesters edit their own drafts with create rights; others need edit on the order.
    const po = await db.purchaseOrder.findUnique({ where: { id }, select: { requestedById: true } });
    const allowed = po && (po.requestedById === user.id ? can(user, "purchases", "create") : Boolean(await guard(user, id, "edit")));
    if (!allowed) return { error: "You cannot change this order." };
  } else if (!can(user, "purchases", "create")) return { error: "You cannot raise purchase orders." };
  const raw = formToObject(formData);
  const s = (k: string) => (String(raw[k] ?? "").trim() === "" ? null : String(raw[k]).trim());
  const lines: PurchaseInput["lines"] = [];
  for (let i = 0; i < PURCHASE_LINE_ROWS; i++) {
    const description = s(`line_desc_${i}`);
    const productId = s(`line_product_${i}`);
    if (!description && !productId) continue;
    let desc = description;
    if (!desc && productId) desc = (await db.product.findUnique({ where: { id: productId }, select: { name: true } }))?.name ?? null;
    lines.push({
      productId,
      description: desc ?? "",
      quantity: s(`line_qty_${i}`) ?? 1,
      unitPrice: s(`line_price_${i}`) ?? 0,
      partNumber: s(`line_part_${i}`),
      taxRate: s(`line_tax_${i}`) ?? 0,
      costCenterId: s(`line_cc_${i}`),
      glCodeId: s(`line_gl_${i}`),
    });
  }
  let orderId: string;
  try {
    orderId = (
      await savePurchase(
        id,
        { title: s("title") ?? "", vendorId: s("vendorId"), ownerId: s("ownerId"), currency: s("currency"), costCenterId: s("costCenterId"), glCodeId: s("glCodeId"), siteId: s("siteId"), expectedAt: s("expectedAt") as never, requiredBy: s("requiredBy") as never, notes: s("notes"), lines,
          discountPercent: s("discountPercent") ?? 0,
          shippingCost: s("shippingCost") ?? 0,
          salesTaxPercent: s("salesTaxPercent") ?? 0,
          additionalTaxPercent: s("additionalTaxPercent") ?? 0,
          costAdjustment: s("costAdjustment") ?? 0,
          shippingAddress: s("shippingAddress"),
          billingAddress: s("billingAddress"),
          terms: s("terms"),
          place: s("place"),
          signingAuthority: s("signingAuthority"),
        },
        actorOf(user),
        { custom: readRecordFieldInput(formData) },
      )
    ).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/purchases");
  redirect(`/purchases/${orderId}`);
}

/**
 * Runs a step after checking the user's scope on this order: `own` steps are open to the
 * requester (with create rights) or anyone who may edit the order; others need `action`
 * on this order (approve or edit), not just somewhere.
 */
async function step(id: string, need: { action: string; own?: boolean }, fn: (u: CurrentUser) => Promise<unknown>, message: string): Promise<FormState> {
  const user = await requireUser();
  const visible = await guard(user, id, "view");
  if (!visible) return { error: "You cannot change this order." };
  if (need.own) {
    const po = await db.purchaseOrder.findUnique({ where: { id }, select: { requestedById: true } });
    const mine = po?.requestedById === user.id && can(user, "purchases", "create");
    if (!mine && !(await guard(user, id, "edit"))) return { error: "You cannot change this order." };
  } else if (!(await guard(user, id, need.action))) return { error: "You cannot do that on this order." };
  try {
    await fn(user);
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/purchases/${id}`);
  return { ok: true, message };
}

export async function submitAction(id: string) {
  return step(id, { action: "create", own: true }, (u) => submitPurchase(id, actorOf(u)), "Sent for approval.");
}

export async function decideAction(id: string, _: FormState, formData: FormData) {
  const approve = formData.get("decision") === "APPROVE";
  return step(id, { action: "approve" }, (u) => decidePurchase(id, approve, String(formData.get("comment") ?? "").trim() || null, actorOf(u)), approve ? "Approved." : "Rejected.");
}

export async function orderedAction(id: string) {
  return step(id, { action: "edit" }, (u) => markOrdered(id, actorOf(u)), "Marked as ordered.");
}

export async function closeAction(id: string) {
  return step(id, { action: "edit" }, (u) => closePurchase(id, actorOf(u)), "Order closed.");
}

export async function cancelAction(id: string) {
  return step(id, { action: "edit", own: true }, (u) => cancelPurchase(id, actorOf(u)), "Cancelled.");
}

export async function receiveAction(id: string, _: FormState, formData: FormData) {
  const quantities: Record<string, number> = {};
  for (const [k, v] of formData.entries()) if (k.startsWith("recv_") && String(v).trim()) quantities[k.slice(5)] = Number(v);
  return step(id, { action: "edit" }, (u) => receiveGoods(id, quantities, actorOf(u)), "Goods received.");
}

export async function invoiceAction(id: string, _: FormState, formData: FormData) {
  const raw = formToObject(formData);
  return step(id, { action: "edit" }, (u) => addInvoice(id, raw as never, u.id), "Invoice recorded.");
}

export async function paymentAction(id: string, _: FormState, formData: FormData) {
  const raw = formToObject(formData);
  return step(id, { action: "edit" }, (u) => addPayment(id, raw as never, u.id), "Payment recorded.");
}

export async function removeBillingAction(id: string, kind: "invoice" | "payment", entryId: string) {
  return step(id, { action: "edit" }, (u) => removeBillingEntry(id, kind, entryId, u.id), "Removed.");
}
