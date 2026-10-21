"use server";

import { readRecordFieldInput } from "@/lib/record-fields";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { ContractError, contractWhereFor, linkAsset, renewContract, saveContract, trashContract, type Actor } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { addContractNote, cancelContract, sendContractEmail, type ComposeKind } from "@/lib/contracts/mails";
import { formToObject, type FormState } from "@/lib/form";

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
        { custom: readRecordFieldInput(formData), siteIds: formData.getAll("siteIds").map(String).filter(Boolean) },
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
