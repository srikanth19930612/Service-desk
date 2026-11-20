"use server";

import { readRecordFieldInput } from "@/lib/record-fields";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { ContractError, contractTrashWhereFor, contractWhereFor, deleteContractForever, linkAsset, markContractActive, renewContract, restoreContract, saveContract, trashContract, type Actor } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { linkPurchaseOrder, setParent } from "@/lib/contracts/relations";
import { purchaseWhereFor } from "@/lib/purchases/service";
import { trailingRecordNumber } from "@/lib/record-number";
import { addContractNote, cancelContract, sendContractEmail, type ComposeKind } from "@/lib/contracts/mails";
import { formToObject, type FormState } from "@/lib/form";
import { seenOptions } from "@/lib/edit-collisions";

const actorOf = (u: CurrentUser): Actor => ({ id: u.id, name: u.name, type: "user" });
function fail(err: unknown): FormState {
  if (err instanceof ContractError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

async function guard(user: CurrentUser, id: string, action: string) {
  const scope = contractWhereFor(user, action);
  return scope ? db.contract.findFirst({ where: { AND: [scope, { id }] }, select: { id: true } }) : null;
}

export async function saveContractAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (id ? !(await guard(user, id, "edit")) : !can(user, "contracts", "create")) return { error: "You cannot change contracts." };
  const raw = formToObject(formData);
  const s = (k: string) => (String(raw[k] ?? "").trim() === "" ? null : String(raw[k]).trim());
  if (!s("endDate") && formData.get("indefinite") !== "on") return { fieldErrors: { endDate: ["Pick an end date, or tick \"No end date\"."] } };
  let contractId: string;
  try {
    contractId = (
      await saveContract(
        id,
        {
          name: s("name") ?? "",
          description: s("description"),
          contractTypeId: s("contractTypeId"),
          vendorId: s("vendorId"),
          ownerId: s("ownerId"),
          startDate: s("startDate") as never,
          endDate: (formData.get("indefinite") === "on" ? null : s("endDate")) as never,
          value: s("value"),
          notifyDaysBefore: s("notifyDaysBefore") ?? 30,
          notifyUserIds: formData.getAll("notifyUserIds").map(String).filter(Boolean),
          emailsToNotify: (s("emailsToNotify") ?? "").split(/[,;\s]+/).filter(Boolean),
          requestBeforeDays: s("requestBeforeDays"),
          autoRenew: formData.get("autoRenew") === "on",
          prolongationMonths: s("prolongationMonths"),
          supportDetails: s("supportDetails"),
          parentId: s("parentId"),
        },
        actorOf(user),
        // Save Draft keeps it a draft; Save makes a draft active.
        // Phase 275: an edit page opened before someone else's change asks before putting their values back.
        { custom: readRecordFieldInput(formData), siteIds: formData.getAll("siteIds").map(String).filter(Boolean), draft: formData.get("draft") === "1", ...(id ? seenOptions(formData, user) : {}) },
      )
    ).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/contracts");
  redirect(`/contracts/${contractId}`);
}

export async function renewAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "edit")) || !can(user, "contracts", "create")) return { error: "You cannot renew this contract." };
  const end = String(formData.get("endDate") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return { fieldErrors: { endDate: ["Pick the new end date."] } };
  let renewedId: string;
  try {
    renewedId = (await renewContract(id, new Date(`${end}T00:00:00Z`), actorOf(user))).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/contracts");
  redirect(`/contracts/${renewedId}`);
}

/** The reference's Mark as Active, on a draft. */
export async function markActiveAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "edit"))) return { error: "You cannot change this contract." };
  try {
    await markContractActive(id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/contracts");
  revalidatePath(`/contracts/${id}`);
  return { ok: true, message: "The contract is active." };
}

/** The list's Delete: the ticked contracts the person may delete go to the trash. */
export async function bulkTrashContractsAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const ids = [...new Set(formData.getAll("ids").map(String).filter(Boolean))];
  if (!ids.length) return { error: "Select the contracts to delete." };
  if (ids.length > 100) return { error: "Select at most 100 contracts at a time." };
  let done = 0;
  for (const id of ids) {
    if (!(await guard(user, id, "delete"))) continue;
    await trashContract(id, actorOf(user));
    done++;
  }
  revalidatePath("/contracts");
  if (!done) return { error: "You cannot delete the selected contracts." };
  return { ok: true, message: `Moved ${done} contract${done === 1 ? "" : "s"} to the trash.` };
}

/** The trash's Restore and Delete (for good), on the ticked contracts. */
export async function trashedContractsAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const scope = contractTrashWhereFor(user);
  if (!scope) return { error: "You cannot change the trash." };
  const ids = [...new Set(formData.getAll("ids").map(String).filter(Boolean))];
  if (!ids.length) return { error: "Select the contracts first." };
  const forever = formData.get("op") === "purge";
  const mine = await db.contract.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } });
  try {
    for (const { id } of mine) await (forever ? deleteContractForever(id, actorOf(user)) : restoreContract(id, actorOf(user)));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/contracts");
  if (!mine.length) return { error: "You cannot change the selected contracts." };
  return { ok: true, message: `${forever ? "Deleted" : "Restored"} ${mine.length} contract${mine.length === 1 ? "" : "s"}.` };
}

export async function trashContractAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "delete"))) return { error: "You cannot delete this contract." };
  await trashContract(id, actorOf(user));
  revalidatePath("/contracts");
  redirect("/contracts");
}

/** Link or unlink an asset; the asset must be one the user can see. */
export async function contractAssetAction(id: string, link: boolean, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "edit"))) return { error: "You cannot change this contract." };
  const scope = assetWhereFor(user, "view");
  const assetId = String(formData.get("assetId") ?? "");
  const tag = String(formData.get("assetTag") ?? "").trim();
  const asset = scope && (assetId || tag) ? await db.asset.findFirst({ where: { AND: [scope, assetId ? { id: assetId } : { tag }] }, select: { id: true } }) : null;
  if (!asset) return { fieldErrors: { assetTag: ["No asset with that tag that you can see."] } };
  await linkAsset(id, asset.id, actorOf(user), link);
  revalidatePath(`/contracts/${id}`);
  return { ok: true, message: link ? "Asset linked." : "Asset unlinked." };
}

/** Cancel Contract, with the reason, for whoever may edit it. */
export async function cancelContractAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "edit"))) return { error: "You cannot cancel this contract." };
  try {
    await cancelContract(id, String(formData.get("reason") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/contracts/${id}`);
  revalidatePath("/contracts");
  return { ok: true, message: "Contract canceled." };
}

export async function addContractNoteAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "edit"))) return { error: "You cannot add notes to this contract." };
  try {
    await addContractNote(id, String(formData.get("body") ?? ""), { id: user.id, name: user.name, type: "user" });
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/contracts/${id}`);
  return { ok: true, message: "Note added." };
}

/** Email the Owner / Email the Vendor. The recipient comes from the contract, never the form. */
export async function sendContractEmailAction(id: string, kind: ComposeKind, _: FormState, formData: FormData): Promise<FormState> {
  if (kind !== "owner" && kind !== "vendor") return { error: "Choose whom to email." };
  const user = await requireUser();
  if (!(await guard(user, id, "edit"))) return { error: "You cannot email about this contract." };
  try {
    await sendContractEmail(id, kind, { subject: String(formData.get("subject") ?? ""), body: String(formData.get("body") ?? "") }, { id: user.id, name: user.name, type: "user" });
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/contracts/${id}`);
  redirect(`/contracts/${id}?tab=conversations`);
}

/** Select Parent Contract (an empty choice removes the parent). */
export async function setParentAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "edit"))) return { error: "You cannot change this contract." };
  const parentId = String(formData.get("parentId") ?? "") || null;
  if (parentId && !(await guard(user, parentId, "view"))) return { fieldErrors: { parentId: ["Choose another contract."] } };
  try {
    await setParent(id, parentId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/contracts/${id}`);
  return { ok: true, message: parentId ? "Parent contract set." : "Parent contract removed." };
}

/** Associate Child Contract: the chosen contract becomes part of this one. */
export async function addChildAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const childId = String(formData.get("childId") ?? "");
  if (!(await guard(user, id, "edit")) || !childId || !(await guard(user, childId, "edit"))) return { fieldErrors: { childId: ["Choose a contract you may change."] } };
  try {
    await setParent(childId, id, actorOf(user));
  } catch (err) {
    if (err instanceof ContractError) return { error: err.message, fieldErrors: { childId: [err.message] } };
    throw err;
  }
  revalidatePath(`/contracts/${id}`);
  return { ok: true, message: "Child contract added." };
}

/** Takes a child contract out of this one. */
export async function removeChildAction(id: string, childId: string): Promise<FormState> {
  const user = await requireUser();
  const child = await db.contract.findFirst({ where: { id: childId, parentId: id }, select: { id: true } });
  if (!child || !(await guard(user, id, "edit")) || !(await guard(user, childId, "edit"))) return { error: "You cannot change these contracts." };
  await setParent(childId, null, actorOf(user));
  revalidatePath(`/contracts/${id}`);
  return { ok: true, message: "Child contract removed." };
}

/** Associates (or dissociates) a purchase order the person can see, by its number. */
export async function contractPurchaseAction(id: string, link: boolean, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "edit"))) return { error: "You cannot change this contract." };
  const scope = purchaseWhereFor(user, "view");
  const poId = String(formData.get("purchaseOrderId") ?? "");
  const number = trailingRecordNumber(formData.get("purchaseOrder"));
  const po = scope && (poId || number) ? await db.purchaseOrder.findFirst({ where: { AND: [scope, poId ? { id: poId } : { number: number! }] }, select: { id: true } }) : null;
  if (!po) return { fieldErrors: { purchaseOrder: ["No purchase order with that number that you can see."] } };
  try {
    await linkPurchaseOrder(id, po.id, link, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/contracts/${id}`);
  return { ok: true, message: link ? "Purchase order associated." : "Purchase order dissociated." };
}
