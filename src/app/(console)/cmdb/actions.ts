"use server";

import { readRecordFieldInput, TYPE_MARKER } from "@/lib/record-fields";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assetWhereFor, oneAssetWhere } from "@/lib/assets/scope";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { oneChangeWhere } from "@/lib/changes/scope";
import { linkCi, linkRequestAsset } from "@/lib/cmdb/links";
import { addRelationship, ciWhereFor, CmdbError, createCiForAsset, oneCiWhere, removeRelationship, retireCi, saveCi, type CiInput, type CmdbActor } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { oneProblemWhere } from "@/lib/problems/scope";
import { oneRequestWhere } from "@/lib/requests/scope";

const actorOf = (u: CurrentUser): CmdbActor => ({ id: u.id, name: u.name, type: "user" });

function fail(err: unknown): FormState {
  if (err instanceof CmdbError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

async function visibleCi(user: CurrentUser, id: string, action = "view") {
  const where = oneCiWhere(user, action, id);
  return where ? db.ci.findFirst({ where, select: { id: true } }) : null;
}

export async function saveCiAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (id ? !(await visibleCi(user, id, "edit")) : !can(user, "assets", "create")) return { error: "You cannot change the CMDB." };
  const raw = formToObject(formData);
  const s = (k: string) => (String(raw[k] ?? "").trim() === "" ? null : String(raw[k]).trim());
  let ciId: string;
  try {
    ciId = (
      await saveCi(
        id,
        { name: s("name") ?? "", ciTypeId: s("ciTypeId") ?? "", status: (s("status") ?? "ACTIVE") as CiInput["status"], description: s("description"), ownerId: s("ownerId"), siteId: s("siteId") },
        actorOf(user),
        { custom: readRecordFieldInput(formData), customType: String(formData.get(TYPE_MARKER) ?? "") || null },
      )
    ).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/cmdb");
  redirect(`/cmdb/${ciId}`);
}

export async function retireCiAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await visibleCi(user, id, "delete"))) return { error: "You cannot delete this CI." };
  await retireCi(id, actorOf(user));
  revalidatePath("/cmdb");
  redirect("/cmdb");
}

export async function addRelationshipAction(ciId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await visibleCi(user, ciId, "edit"))) return { error: "You cannot change this CI." };
  const otherName = String(formData.get("other") ?? "").trim();
  const direction = formData.get("direction") === "in" ? "in" : "out";
  const typeId = String(formData.get("typeId") ?? "");
  const scope = ciWhereFor(user, "view");
  const other = otherName && scope ? await db.ci.findFirst({ where: { AND: [scope, { name: { equals: otherName, mode: "insensitive" } }] }, select: { id: true } }) : null;
  if (!other) return { fieldErrors: { other: ["No CI with that name that you can see."] } };
  try {
    if (direction === "out") await addRelationship(ciId, other.id, typeId, actorOf(user));
    else await addRelationship(other.id, ciId, typeId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/cmdb/${ciId}`);
  return { ok: true, message: "Relationship added." };
}

export async function removeRelationshipAction(ciId: string, relId: string): Promise<FormState> {
  const user = await requireUser();
  const rel = await db.ciRelationship.findUnique({ where: { id: relId }, select: { fromId: true, toId: true } });
  if (!rel || (rel.fromId !== ciId && rel.toId !== ciId) || !(await visibleCi(user, ciId, "edit"))) return { error: "You cannot change this CI." };
  try {
    await removeRelationship(relId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/cmdb/${ciId}`);
}

export async function addAssetToCmdbAction(assetId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const where = oneAssetWhere(user, "edit", assetId);
  if (!where || !can(user, "assets", "create") || !(await db.asset.findFirst({ where, select: { id: true } }))) return { error: "You cannot add this asset to the CMDB." };
  try {
    await createCiForAsset(assetId, String(formData.get("ciTypeId") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/assets/${assetId}`);
  return { ok: true, message: "Added to the CMDB." };
}

// Links ------------------------------------------------------------------------------

/** Request <-> asset. The user must edit the request and see the asset. */
export async function requestAssetAction(requestId: string, link: boolean, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const rw = oneRequestWhere(user, "edit", requestId);
  const request = rw ? await db.request.findFirst({ where: rw, select: { number: true } }) : null;
  if (!request) return { error: "You cannot edit this request." };
  const tag = String(formData.get("assetTag") ?? "").trim();
  const assetId = String(formData.get("assetId") ?? "");
  const scope = assetWhereFor(user, "view");
  const asset = scope && (assetId || tag) ? await db.asset.findFirst({ where: { AND: [scope, assetId ? { id: assetId } : { tag }] }, select: { id: true } }) : null;
  if (!asset) return { fieldErrors: { assetTag: ["No asset with that tag that you can see."] } };
  await linkRequestAsset(requestId, asset.id, actorOf(user), link);
  revalidatePath(`/requests/${request.number}`);
  return { ok: true, message: link ? "Asset linked." : "Asset unlinked." };
}

/** Problem or change <-> CI. The user must edit the record and see the CI. */
export async function itsmCiAction(kind: "problem" | "change", ownerId: string, link: boolean, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const ow = kind === "problem" ? oneProblemWhere(user, "edit", ownerId) : oneChangeWhere(user, "edit", ownerId);
  const owner = ow
    ? kind === "problem"
      ? await db.problem.findFirst({ where: ow as never, select: { number: true } })
      : await db.change.findFirst({ where: ow as never, select: { number: true } })
    : null;
  if (!owner) return { error: "You cannot edit this record." };
  const scope = ciWhereFor(user, "view");
  const ciId = String(formData.get("ciId") ?? "");
  const name = String(formData.get("ci") ?? "").trim();
  const ci = scope
    ? await db.ci.findFirst({ where: { AND: [scope, ciId ? { id: ciId } : { name: { equals: name, mode: "insensitive" } }] }, select: { id: true } })
    : null;
  if (!ci) return { fieldErrors: { ci: ["No CI with that name that you can see."] } };
  await linkCi(kind, ownerId, ci.id, actorOf(user), link);
  revalidatePath(`/${kind === "problem" ? "problems" : "changes"}/${owner.number}`);
  return { ok: true, message: link ? "CI linked." : "CI unlinked." };
}
