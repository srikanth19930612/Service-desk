"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assetWhereFor, oneAssetWhere } from "@/lib/assets/scope";
import { AssetError, type AssetActor } from "@/lib/assets/service";
import { addDowngrade, allocateSeat, deleteLicense, recordInstallation, releaseSeat, removeDowngrade, removeInstallation, saveLicense, type LicenseInput } from "@/lib/assets/software";
import { readRecordFieldInput } from "@/lib/record-fields";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";

const actorOf = (u: CurrentUser): AssetActor => ({ id: u.id, name: u.name, type: "user" });

function fail(err: unknown): FormState {
  if (err instanceof AssetError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

async function needEdit(): Promise<CurrentUser | null> {
  const user = await requireUser();
  return can(user, "assets", "edit") ? user : null;
}

export async function saveLicenseAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await needEdit();
  if (!user) return { error: "You cannot manage licences." };
  const raw = formToObject(formData);
  const s = (k: string) => (String(raw[k] ?? "").trim() === "" ? null : String(raw[k]).trim());
  let licenseId: string;
  try {
    licenseId = (
      await saveLicense(
        id,
        {
          softwareId: s("softwareId") ?? "",
          name: s("name") ?? "",
          licenseType: (s("licenseType") ?? "PER_SEAT") as LicenseInput["licenseType"],
          licenseTypeId: s("licenseTypeId"),
          seats: s("seats"),
          // Only asset admins can set the key; for others the stored key is kept.
          licenseKey: can(user, "admin.assets", "manage") ? s("licenseKey") : null,
          purchaseDate: s("purchaseDate"),
          expiresAt: s("expiresAt"),
          cost: s("cost"),
          vendorId: s("vendorId"),
          contractId: s("contractId"),
          notes: s("notes"),
          isOrganization: s("isOrganization") === "yes",
          siteId: s("siteId"),
          departmentId: s("departmentId"),
          renewalType: s("renewalType"),
        } as LicenseInput,
        actorOf(user),
        { custom: readRecordFieldInput(formData) },
      )
    ).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/assets/software");
  redirect(`/assets/software/licenses/${licenseId}`);
}

/** Downgrade rights: other software the licence may cover. Only asset admins set their keys. */
export async function addDowngradeAction(licenseId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await needEdit();
  if (!user) return { error: "You cannot manage licences." };
  const key = can(user, "admin.assets", "manage") ? String(formData.get("licenseKey") ?? "") : null;
  try {
    await addDowngrade(licenseId, String(formData.get("softwareId") ?? ""), key, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/assets/software/licenses/${licenseId}`);
  revalidatePath("/assets/software");
  return { ok: true, message: "Downgrade right added." };
}

export async function removeDowngradeAction(licenseId: string, downgradeId: string): Promise<FormState> {
  const user = await needEdit();
  if (!user) return { error: "You cannot manage licences." };
  const d = await db.licenseDowngrade.findUnique({ where: { id: downgradeId }, select: { licenseId: true } });
  if (d?.licenseId !== licenseId) return { error: "That right is not on this licence." };
  await removeDowngrade(downgradeId, actorOf(user));
  revalidatePath(`/assets/software/licenses/${licenseId}`);
  revalidatePath("/assets/software");
}

export async function deleteLicenseAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "assets", "delete")) return { error: "You cannot delete licences." };
  try {
    await deleteLicense(id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/assets/software");
  redirect("/assets/software");
}

export async function allocateAction(licenseId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await needEdit();
  if (!user) return { error: "You cannot manage licences." };
  const userId = String(formData.get("userId") ?? "");
  const tag = String(formData.get("assetTag") ?? "").trim();
  let assetId: string | undefined;
  if (tag) {
    const scope = assetWhereFor(user, "view");
    const a = scope ? await db.asset.findFirst({ where: { AND: [scope, { tag }] }, select: { id: true } }) : null;
    if (!a) return { fieldErrors: { assetTag: ["No asset with that tag that you can see."] } };
    assetId = a.id;
  }
  if (!assetId && !userId) return { error: "Choose an asset or a person." };
  if (assetId && userId) return { error: "Choose an asset or a person, not both." };
  try {
    await allocateSeat(licenseId, { assetId, userId: userId || undefined }, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/assets/software/licenses/${licenseId}`);
  return { ok: true, message: "Seat given." };
}

export async function releaseAction(licenseId: string, allocationId: string): Promise<FormState> {
  const user = await needEdit();
  if (!user) return { error: "You cannot manage licences." };
  const a = await db.licenseAllocation.findUnique({ where: { id: allocationId }, select: { licenseId: true, assetId: true } });
  if (a?.licenseId !== licenseId) return { error: "That seat is not on this licence." };
  try {
    await releaseSeat(allocationId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/assets/software/licenses/${licenseId}`);
  if (a.assetId) revalidatePath(`/assets/${a.assetId}`);
}

export async function addInstallationAction(assetId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const where = oneAssetWhere(user, "edit", assetId);
  if (!where || !(await db.asset.findFirst({ where, select: { id: true } }))) return { error: "You cannot edit this asset." };
  try {
    await recordInstallation(assetId, String(formData.get("softwareId") ?? ""), String(formData.get("version") ?? "").trim() || null, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/assets/${assetId}`);
  return { ok: true, message: "Recorded." };
}

export async function removeInstallationAction(assetId: string, installationId: string): Promise<FormState> {
  const user = await requireUser();
  const where = oneAssetWhere(user, "edit", assetId);
  const inst = await db.softwareInstallation.findUnique({ where: { id: installationId }, select: { assetId: true } });
  if (!where || inst?.assetId !== assetId || !(await db.asset.findFirst({ where, select: { id: true } }))) return { error: "You cannot edit this asset." };
  try {
    await removeInstallation(installationId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/assets/${assetId}`);
}
