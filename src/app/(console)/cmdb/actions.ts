"use server";

import { zoneOf } from "@/lib/time";
import { readRecordFieldInput, TYPE_MARKER } from "@/lib/record-fields";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { linkAsset, type AssetOwnerKind } from "@/lib/assets/links";
import { assetWhereFor, oneAssetWhere } from "@/lib/assets/scope";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { oneChangeWhere } from "@/lib/changes/scope";
import { linkCi, linkRequestAsset, type CiOwnerKind } from "@/lib/cmdb/links";
import { oneReleaseWhere } from "@/lib/releases/scope";
import { CiBulkSchema, ciBulkSummary, markNotes, markSummary } from "@/lib/cmdb/bulk";
import { addAssetsToCmdb, addRelationship, bulkUpdateCis, ciWhereFor, CmdbError, createCiForAsset, oneCiWhere, removeRelationship, retireCi, saveCi, type CmdbActor } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { deleteDowntime, saveDowntime } from "@/lib/cmdb/downtimes";
import { fromLocalInput } from "@/lib/local-time";
import { stageRights } from "@/lib/stage-roles";
import { formToObject, type FormState } from "@/lib/form";
import { oneProblemWhere } from "@/lib/problems/scope";
import { oneRequestWhere } from "@/lib/requests/scope";
import { seenOptions } from "@/lib/edit-collisions";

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
        { name: s("name") ?? "", ciTypeId: s("ciTypeId") ?? "", stateId: s("stateId"), description: s("description"), ownerId: s("ownerId"), managedById: s("managedById"), siteId: s("siteId") },
        actorOf(user),
        // Phase 275: an edit page opened before someone else's change asks before putting their values back.
        { custom: readRecordFieldInput(formData), customType: String(formData.get(TYPE_MARKER) ?? "") || null, ...(id ? seenOptions(formData, user) : {}) },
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

/**
 * Phase 407: Delete in a row's menu on the list. The same check and the same delete as the CI
 * page's (retireCiAction), but the person stays on the list they were reading.
 */
export async function retireCiFromListAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await visibleCi(user, id, "delete"))) return { error: "You cannot delete this CI." };
  try {
    await retireCi(id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/cmdb");
  return { ok: true, message: "CI deleted." };
}

/**
 * Phase 407: the list's "Modify CI type" and "Modify state" for the ticked CIs. The ids are read
 * again inside the person's edit scope (bulkUpdateCis); those outside it are counted, not changed.
 */
export async function bulkCiAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!ciWhereFor(user, "edit")) return { error: "You cannot change CIs." };
  const op = String(formData.get("op") ?? "");
  if (op !== "type" && op !== "state") return { error: "Choose what to change." };
  const parsed = CiBulkSchema.safeParse({ op, ciTypeId: String(formData.get("bulkTypeId") ?? ""), stateId: String(formData.get("bulkStateId") ?? "") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Choose what to change." };
  try {
    const result = await bulkUpdateCis(user, formData.getAll("ids"), parsed.data, actorOf(user));
    revalidatePath("/cmdb");
    const message = ciBulkSummary(parsed.data.op, result.to, result);
    return result.skipped ? { error: message } : { ok: true, message };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Phase 407: "Mark as CIs": a CI of the chosen type for each ticked asset. It takes the right to
 * add CIs and an edit scope on assets, as "Add to CMDB" on an asset's page does; each asset is
 * read again inside that scope (addAssetsToCmdb).
 */
export async function markAssetsAsCisAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!assetWhereFor(user, "edit") || !can(user, "assets", "create")) return { error: "You cannot add assets to the CMDB." };
  try {
    const result = await addAssetsToCmdb(user, formData.getAll("ids"), String(formData.get("ciTypeId") ?? ""), actorOf(user));
    revalidatePath("/cmdb");
    revalidatePath("/cmdb/mark-as-cis");
    revalidatePath("/assets");
    const message = markSummary(result);
    const notes = markNotes(result);
    return result.skipped || result.failed.length ? { error: message, notes } : { ok: true, message };
  } catch (err) {
    // The page's form shows one message, so a refused CI type is said in it.
    if (err instanceof CmdbError) return { error: err.fieldErrors?.ciTypeId?.[0] ?? err.message };
    throw err;
  }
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

/** A downtime planned on the CI's Downtimes tab (new when `downtimeId` is null). */
export async function saveDowntimeAction(ciId: string, downtimeId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await visibleCi(user, ciId, "edit"))) return { error: "You cannot change this CI." };
  const s = (k: string) => (String(formData.get(k) ?? "").trim() === "" ? null : String(formData.get(k)).trim());
  const when = (k: string) => (s(k) ? fromLocalInput(s(k)!, zoneOf(user)) : null);
  // CIs involved: ones the person may change, plus any the downtime already covers.
  const ciIds = [...new Set(formData.getAll("ciIds").map(String).filter(Boolean))];
  if (!ciIds.length) return { fieldErrors: { ciIds: ["Pick at least one CI."] } };
  const had = downtimeId ? (await db.ciDowntimeCi.findMany({ where: { downtimeId }, select: { ciId: true } })).map((l) => l.ciId) : [];
  const editable = ciWhereFor(user, "edit");
  const allowed = editable ? (await db.ci.findMany({ where: { AND: [editable, { id: { in: ciIds } }] }, select: { id: true } })).map((c) => c.id) : [];
  if (ciIds.some((id) => !allowed.includes(id) && !had.includes(id))) return { fieldErrors: { ciIds: ["Pick CIs you can change."] } };
  try {
    await saveDowntime(
      ciId,
      downtimeId,
      {
        description: s("description") ?? "",
        typeId: s("typeId"),
        scheduledStart: when("scheduledStart") ?? (undefined as never),
        scheduledEnd: when("scheduledEnd") ?? (undefined as never),
        actualStart: when("actualStart"),
        actualEnd: when("actualEnd"),
        ciIds,
      },
      actorOf(user),
    );
  } catch (err) {
    return fail(err);
  }
  for (const id of new Set([ciId, ...ciIds, ...had])) revalidatePath(`/cmdb/${id}`);
  return { ok: true, message: downtimeId ? "Downtime saved." : "Downtime added." };
}

export async function deleteDowntimeAction(ciId: string, downtimeId: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await visibleCi(user, ciId, "edit"))) return { error: "You cannot change this CI." };
  try {
    await deleteDowntime(ciId, downtimeId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/cmdb/${ciId}`);
  return { ok: true, message: "Downtime deleted." };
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
/** The problem, change or release the user may edit, with its number for the page path. */
async function editableRecord(user: CurrentUser, kind: "problem" | "change" | "release", id: string) {
  if (kind === "problem") {
    const w = oneProblemWhere(user, "edit", id);
    return w ? db.problem.findFirst({ where: w, select: { number: true } }) : null;
  }
  // Changes and releases: the person's roles must also allow editing the current stage.
  const stageOk = async (module: "CHANGE" | "RELEASE") => {
    const rights = await stageRights(user, module, id);
    return Boolean(rights?.canEdit(rights.stage));
  };
  if (kind === "change") {
    const w = oneChangeWhere(user, "edit", id);
    const c = w ? await db.change.findFirst({ where: w, select: { number: true } }) : null;
    return c && (await stageOk("CHANGE")) ? c : null;
  }
  const w = oneReleaseWhere(user, "edit", id);
  const r = w ? await db.release.findFirst({ where: w, select: { number: true } }) : null;
  return r && (await stageOk("RELEASE")) ? r : null;
}

export async function itsmCiAction(kind: CiOwnerKind, ownerId: string, link: boolean, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const owner = await editableRecord(user, kind, ownerId);
  if (!owner) return { error: "You cannot edit this record." };
  const scope = ciWhereFor(user, "view");
  const ciId = String(formData.get("ciId") ?? "");
  const name = String(formData.get("ci") ?? "").trim();
  const ci = scope
    ? await db.ci.findFirst({ where: { AND: [scope, ciId ? { id: ciId } : { name: { equals: name, mode: "insensitive" } }] }, select: { id: true, state: { select: { type: true } } } })
    : null;
  if (!ci) return { fieldErrors: { ci: ["No CI with that name that you can see."] } };
  // End-of-life CIs keep the links they have but get no new ones.
  if (link && ci.state.type === "END_OF_LIFE") return { fieldErrors: { ci: ["That CI is at end of life; it cannot be linked."] } };
  await linkCi(kind, ownerId, ci.id, actorOf(user), link);
  revalidatePath(`/${kind}s/${owner.number}`);
  return { ok: true, message: link ? "CI linked." : "CI unlinked." };
}

/** Links or unlinks an asset "involved" in a problem, change or release, by id or by tag. */
export async function itsmAssetAction(kind: AssetOwnerKind, ownerId: string, link: boolean, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const owner = await editableRecord(user, kind, ownerId);
  if (!owner) return { error: "You cannot edit this record." };
  const scope = assetWhereFor(user, "view");
  const assetId = String(formData.get("assetId") ?? "");
  const tag = String(formData.get("assetTag") ?? "").trim();
  const asset = scope ? await db.asset.findFirst({ where: { AND: [scope, assetId ? { id: assetId } : { tag: { equals: tag, mode: "insensitive" } }] }, select: { id: true } }) : null;
  if (!asset) return { fieldErrors: { assetTag: ["No asset with that tag that you can see."] } };
  await linkAsset(kind, ownerId, asset.id, actorOf(user), link);
  revalidatePath(`/${kind}s/${owner.number}`);
  return { ok: true, message: link ? "Asset linked." : "Asset unlinked." };
}
