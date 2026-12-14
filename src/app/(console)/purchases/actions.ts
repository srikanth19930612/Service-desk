"use server";

import { addInvoice, addPayment, removeBillingEntry } from "@/lib/purchases/billing";
import { readRecordFieldInput } from "@/lib/record-fields";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { duplicatePurchase } from "@/lib/copy-records";
import { savingAnyway, seenOptions } from "@/lib/edit-collisions";
import { PurchaseLinkError, setPurchaseRequest } from "@/lib/purchases/notices";
import { db } from "@/lib/db";
import { addPurchaseNote, remindApprovers, sendPurchaseEmail, type ComposeKind } from "@/lib/purchases/mails";
import { formToObject, type FormState } from "@/lib/form";
import { MAX_LINES_MESSAGE, postedLineRows, PURCHASE_MAX_LINES, ROWS_DRAWN_FIELD } from "@/lib/purchases/line-rows";
import { lineDefaults } from "@/lib/purchases/vendor-items";
import {
  cancelPurchase,
  closePurchase,
  decidePurchase,
  deletePurchasesForGood,
  markOrdered,
  PurchaseError,
  purchaseWhereFor,
  receiveGoods,
  restorePurchases,
  savePurchase,
  submitPurchase,
  trashPurchases,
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
  // Phase 277: every row the form posted, however many it had (it draws a row for each line the
  // order has and more on request); a row with no description and no item is empty.
  const rows = postedLineRows(Object.keys(raw));
  const filled = rows.filter((i) => s(`line_desc_${i}`) || s(`line_product_${i}`));
  // Refused before any line is looked up.
  if (filled.length > PURCHASE_MAX_LINES) return { error: MAX_LINES_MESSAGE };
  for (const i of filled) {
    const description = s(`line_desc_${i}`);
    // The item picker holds a product id, or "service:<id>" for a service line.
    const item = s(`line_product_${i}`);
    const serviceId = item?.startsWith("service:") ? item.slice("service:".length) : null;
    const productId = serviceId ? null : item;
    // A picked product or service fills the description, part number and GL code left empty; the
    // price left empty is the order vendor's price for it, else its cost (see lineDefaults).
    const picked = serviceId
      ? await db.service.findUnique({ where: { id: serviceId }, select: { name: true, partNumber: true, glCodeId: true } })
      : productId
        ? await db.product.findUnique({ where: { id: productId }, select: { name: true, partNumber: true } })
        : null;
    const priced = await lineDefaults({ vendorId: s("vendorId"), currency: s("currency"), productId, serviceId, price: s(`line_price_${i}`), taxRate: s(`line_tax_${i}`) });
    lines.push({
      productId,
      serviceId,
      description: description ?? picked?.name ?? "",
      quantity: s(`line_qty_${i}`) ?? 1,
      unitPrice: priced.unitPrice,
      partNumber: s(`line_part_${i}`) ?? picked?.partNumber ?? null,
      taxRate: priced.taxRate,
      costCenterId: s(`line_cc_${i}`),
      glCodeId: s(`line_gl_${i}`) ?? (picked && "glCodeId" in picked ? (picked.glCodeId as string | null) : null),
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
        // Phase 276: the edit page's mark (a new order, from the same action, is not checked).
        // Phase 277: and the rows the page had, so one that could not show every line cannot delete
        // the rest. "Save anyway" from a page that drew every line replaces them knowingly; one from a
        // page drawn before every line had a row (no marker) is still held to the count.
        {
          custom: readRecordFieldInput(formData),
          ...(id ? { ...seenOptions(formData, user), ...(savingAnyway(formData) && formData.has(ROWS_DRAWN_FIELD) ? {} : { rowsShown: rows.length }) } : {}),
        },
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
  return step(id, { action: "edit" }, (u) => addInvoice(id, raw as never, { id: u.id, name: u.name }), "Invoice recorded.");
}

export async function paymentAction(id: string, _: FormState, formData: FormData) {
  const raw = formToObject(formData);
  return step(id, { action: "edit" }, (u) => addPayment(id, raw as never, { id: u.id, name: u.name }), "Payment recorded.");
}

export async function removeBillingAction(id: string, kind: "invoice" | "payment", entryId: string) {
  return step(id, { action: "edit" }, (u) => removeBillingEntry(id, kind, entryId, u.id), "Removed.");
}

async function linkRequest(id: string, number: number | null) {
  try {
    return await step(id, { action: "edit", own: true }, (u) => setPurchaseRequest(id, number, u), number === null ? "Request detached." : "Request linked.");
  } catch (err) {
    if (err instanceof PurchaseLinkError) return { error: err.message, fieldErrors: number === null ? undefined : { request: [err.message] } } satisfies FormState;
    throw err;
  }
}

/** Links the order to the service request it is for (by number). */
export async function purchaseRequestAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const raw = String(formData.get("request") ?? "").replace(/^\D+/, "").trim();
  const number = Number(raw);
  if (!raw || !Number.isInteger(number) || number < 1) return { fieldErrors: { request: ["Enter a request number."] } };
  return linkRequest(id, number);
}

export async function detachPurchaseRequestAction(id: string): Promise<FormState> {
  return linkRequest(id, null);
}

export async function duplicatePurchaseAction(id: string): Promise<FormState> {
  const user = await requireUser();
  // SEC-22: copying is a console action, a technician's only, whatever rights a role grants.
  if (user.userType !== "TECHNICIAN" || !(await guard(user, id, "view")) || !can(user, "purchases", "create")) return { error: "You cannot copy this purchase order." };
  let copyId: string;
  try {
    copyId = (await duplicatePurchase(id, actorOf(user))).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/purchases");
  redirect(`/purchases/${copyId}`);
}

/**
 * Phase 192: Delete on the list, and Restore and Delete (for good) on Trashed purchase orders, for
 * the selected orders within the person's delete scope.
 */
export async function bulkPurchaseAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const op = formData.get("op");
  if (op !== "trash" && op !== "restore" && op !== "purge") return { error: "Choose what to do with the selected purchase orders." };
  const ids = [...new Set(formData.getAll("ids").map(String).filter(Boolean))];
  if (!ids.length) return { error: op === "restore" ? "Select at least one purchase order to restore." : "Select at least one purchase order to delete." };
  if (ids.length > 100) return { error: "Select at most 100 purchase orders at a time." };
  const run = op === "trash" ? trashPurchases : op === "restore" ? restorePurchases : deletePurchasesForGood;
  const done = await run(user, ids, actorOf(user));
  revalidatePath("/purchases");
  const word = op === "trash" ? "deleted" : op === "restore" ? "restored" : "deleted for good";
  if (!done) return { error: op === "restore" ? "You cannot restore the selected purchase orders." : "You cannot delete the selected purchase orders." };
  const skipped = ids.length - done;
  return { ok: true, message: `${done} purchase order(s) ${word}.${skipped ? ` ${skipped} could not be ${op === "restore" ? "restored" : "deleted"}.` : ""}` };
}

/** Phase 192: Delete on an order's own page: to the trash, then back to the list. */
export async function deletePurchaseAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await trashPurchases(user, [id], actorOf(user)))) return { error: "You cannot delete this purchase order." };
  revalidatePath("/purchases");
  redirect("/purchases");
}

/** Approval Reminder: the approvers of the step the order waits on. */
export async function remindApproversAction(id: string) {
  return step(id, { action: "edit", own: true }, (u) => remindApprovers(id, { id: u.id, name: u.name }), "Approvers reminded.");
}

export async function addPurchaseNoteAction(id: string, _: FormState, formData: FormData) {
  return step(id, { action: "edit", own: true }, (u) => addPurchaseNote(id, String(formData.get("body") ?? ""), { id: u.id, name: u.name }), "Note added.");
}

/** Email the PO Owner / Vendor. The recipient comes from the order, never the form. */
export async function sendPurchaseEmailAction(id: string, kind: ComposeKind, _: FormState, formData: FormData): Promise<FormState> {
  if (kind !== "owner" && kind !== "vendor") return { error: "Choose whom to email." };
  const result = await step(id, { action: "edit" }, (u) => sendPurchaseEmail(id, kind, { subject: String(formData.get("subject") ?? ""), body: String(formData.get("body") ?? "") }, { id: u.id, name: u.name }), "Email sent.");
  if (!result?.ok) return result;
  redirect(`/purchases/${id}?tab=conversations`);
}
