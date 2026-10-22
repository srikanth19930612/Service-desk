"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { changeAllocation, ConsumableError, consumableWhereFor, createConsumable, moveStock, updateConsumable, type ConsumableActor, type ConsumableInput, type MovementInput } from "@/lib/consumables";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { requestWhereFor } from "@/lib/requests/scope";
import { digitsRecordNumber } from "@/lib/record-number";

const actorOf = (u: CurrentUser): ConsumableActor => ({ id: u.id, name: u.name, type: "user" });

const fail = (err: unknown): FormState => {
  if (err instanceof ConsumableError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
};

async function editable(user: CurrentUser, id: string) {
  const where = consumableWhereFor(user, "edit");
  return where ? db.consumable.findFirst({ where: { AND: [where, { id }] }, select: { id: true } }) : null;
}

export async function saveConsumableAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (id ? !(await editable(user, id)) : !can(user, "assets", "create")) return { error: "You cannot change consumables." };
  const s = (k: string) => String(formData.get(k) ?? "").trim() || null;
  const input: ConsumableInput = {
    name: s("name") ?? "",
    description: s("description"),
    category: s("category"),
    unit: s("unit") ?? "each",
    siteId: s("siteId"),
    vendorId: s("vendorId"),
    trackBatches: formData.get("trackBatches") === "on",
    barcode: s("barcode"),
    location: s("location"),
    unitCost: s("unitCost") as never,
    reorderLevel: (s("reorderLevel") ?? 0) as never,
    reorderQuantity: s("reorderQuantity") as never,
    isActive: formData.get("isActive") === "on",
  };
  let savedId: string;
  try {
    savedId = (id ? await updateConsumable(id, input, actorOf(user)) : await createConsumable(input, actorOf(user))).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/assets/consumables");
  redirect(`/assets/consumables/${savedId}`);
}

export async function moveStockAction(id: string, kind: MovementInput["kind"], _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await editable(user, id))) return { error: "You cannot change this consumable." };
  const s = (k: string) => String(formData.get(k) ?? "").trim();
  let requestId: string | null = null;
  const number = digitsRecordNumber(s("requestNumber"));
  if (kind === "ISSUE" && number) {
    // The request must be one the person may edit.
    const scope = requestWhereFor(user, "edit");
    const r = scope ? await db.request.findFirst({ where: { AND: [scope, { number }] }, select: { id: true } }) : null;
    if (!r) return { fieldErrors: { requestNumber: ["No request with that number that you can edit."] } };
    requestId = r.id;
  }
  const input = {
    kind,
    quantity: s("quantity") as never,
    note: s("note") || null,
    ...(kind === "RECEIVE" ? { lot: s("lot") || null, expiresAt: (s("expiresAt") || null) as never } : {}),
    ...(kind === "ISSUE" ? { userId: s("userId") || null, departmentId: s("departmentId") || null, requestId, lot: s("lot") || null } : {}),
  } as MovementInput;
  try {
    const { consumable } = await moveStock(id, input, actorOf(user));
    revalidatePath(`/assets/consumables/${id}`);
    revalidatePath("/assets/consumables");
    const verb = kind === "RECEIVE" ? "Received" : kind === "ISSUE" ? "Issued" : "Recounted";
    return { ok: true, message: `${verb}. ${consumable.quantity} ${consumable.unit} in stock.` };
  } catch (err) {
    return fail(err);
  }
}

/** Changes how much an earlier issue gave; stock moves by the difference. */
export async function changeAllocationAction(id: string, issueId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await editable(user, id))) return { error: "You cannot change this consumable." };
  const issue = await db.consumableMovement.findUnique({ where: { id: issueId }, select: { consumableId: true } });
  if (issue?.consumableId !== id) return { error: "That issue does not belong to this consumable." };
  const raw = String(formData.get("quantity") ?? "").trim();
  if (!/^\d+$/.test(raw)) return { fieldErrors: { quantity: ["Enter a whole number, 0 or more."] } };
  try {
    const { consumable } = await changeAllocation(issueId, Number(raw), String(formData.get("note") ?? "") || null, actorOf(user));
    revalidatePath(`/assets/consumables/${id}`);
    revalidatePath("/assets/consumables");
    return { ok: true, message: `Allocation changed. ${consumable.quantity} ${consumable.unit} in stock.` };
  } catch (err) {
    return fail(err);
  }
}
