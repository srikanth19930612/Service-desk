"use server";

import { recordImportRun } from "@/lib/imports/wizard";
import { readRecordFieldInput, TYPE_MARKER } from "@/lib/record-fields";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { BulkError, BulkSchema, bulkSummary, bulkUpdateAssets, type BulkInput } from "@/lib/assets/bulk";
import { addToGroup, GroupError } from "@/lib/assets/groups";
import { applyImport, validateImport, type ImportRow } from "@/lib/assets/import";
import { assetWhereFor, oneAssetWhere } from "@/lib/assets/scope";
import { AssetError, createAsset, extendLoan, lendAsset, restoreAsset, returnLoan, trashAsset, updateAsset, type AssetActor, type AssetInput } from "@/lib/assets/service";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { markNotes, markSummary } from "@/lib/cmdb/bulk";
import { addAssetsToCmdb, CmdbError } from "@/lib/cmdb/service";
import { copyAsset } from "@/lib/copy-records";
import { emailAssetUser, setAssetLoanable } from "@/lib/assets/record-actions";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { seenOptions } from "@/lib/edit-collisions";
import { loanDueAt } from "@/lib/assets/loan-dates";
import { zoneOf } from "@/lib/time";

const actorOf = (u: CurrentUser): AssetActor => ({ id: u.id, name: u.name, type: "user" });

function fail(err: unknown): FormState {
  if (err instanceof AssetError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

const KEYS = [
  "name", "tag", "serialNumber", "productId", "stateId", "siteId", "location", "departmentId", "userId", "vendorId", "purchaseDate",
  "purchaseCost", "usefulLifeMonths", "depreciationMethod", "salvageValue", "warrantyExpiry", "hostname", "ipAddress", "macAddress", "notes",
];

async function readInput(user: CurrentUser, formData: FormData): Promise<Partial<AssetInput> | FormState> {
  const raw = formToObject(formData);
  const out: Record<string, unknown> = {};
  for (const k of KEYS) if (k in raw) out[k] = String(raw[k] ?? "") === "" ? null : String(raw[k]);
  // "Part of" is entered as the parent's tag; it must be an asset the user can see.
  if ("parentTag" in raw) {
    const tag = String(raw.parentTag ?? "").trim();
    if (!tag) out.parentId = null;
    else {
      const scope = assetWhereFor(user, "view");
      const parent = scope ? await db.asset.findFirst({ where: { AND: [scope, { tag }] }, select: { id: true } }) : null;
      if (!parent) return { error: "No asset with that tag.", fieldErrors: { parentTag: ["No asset with that tag that you can see."] } };
      out.parentId = parent.id;
    }
  }
  return out as Partial<AssetInput>;
}

async function guard(user: CurrentUser, id: string, action: string) {
  const where = oneAssetWhere(user, action, id);
  return where ? db.asset.findFirst({ where, select: { id: true } }) : null;
}

/** The product type whose fields the form showed (none: only the fields for every asset). */
const shownType = (formData: FormData) => String(formData.get(TYPE_MARKER) ?? "") || null;

export async function saveAsset(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const input = await readInput(user, formData);
  if (input && "error" in input) return input as FormState;
  let assetId: string;
  try {
    if (id) {
      if (!(await guard(user, id, "edit"))) return { error: "You cannot edit this asset." };
      // Phase 275: a page opened before someone else's change asks before putting their values back.
      assetId = (await updateAsset(id, input as Partial<AssetInput>, actorOf(user), undefined, { custom: readRecordFieldInput(formData), customType: shownType(formData), ...seenOptions(formData, user) })).id;
    } else {
      if (!can(user, "assets", "create")) return { error: "You cannot add assets." };
      assetId = (await createAsset({ ...(input as AssetInput), name: String((input as AssetInput).name ?? ""), productId: String((input as AssetInput).productId ?? "") }, actorOf(user), undefined, { custom: readRecordFieldInput(formData), customType: shownType(formData) })).id;
    }
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/assets");
  redirect(`/assets/${assetId}`);
}

async function simple(id: string, action: string, fn: (u: CurrentUser) => Promise<unknown>, message: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, action))) return { error: "You cannot change this asset." };
  try {
    await fn(user);
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/assets/${id}`);
  return { ok: true, message };
}

export async function assignAction(id: string, _: FormState, formData: FormData) {
  const userId = String(formData.get("userId") ?? "");
  if (!userId) return { fieldErrors: { userId: ["Choose a person."] } } satisfies FormState;
  return simple(id, "edit", (u) => updateAsset(id, { userId }, actorOf(u)), "Assigned.");
}

export async function returnAction(id: string): Promise<FormState> {
  return simple(id, "edit", (u) => updateAsset(id, { userId: null }, actorOf(u)), "Returned to store.");
}

export async function lendAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  // A person or a department borrows it, never both.
  const userId = String(formData.get("borrowerId") ?? "") || null;
  const departmentId = String(formData.get("departmentId") ?? "") || null;
  const due = String(formData.get("dueAt") ?? "");
  if (!userId && !departmentId) return { fieldErrors: { borrowerId: ["Choose who borrows it, or a department."] } };
  if (userId && departmentId) return { fieldErrors: { departmentId: ["Choose a person or a department, not both."] } };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return { fieldErrors: { dueAt: ["Pick a return date."] } };
  // Phase 335: due by the end of the day picked, in the zone of the person picking it.
  return simple(id, "edit", (u) => lendAsset(id, userId, loanDueAt(due, zoneOf(u)) ?? new Date(Number.NaN), String(formData.get("notes") ?? "") || null, { ...actorOf(u), timeZone: zoneOf(u) }, departmentId), "Lent.");
}

export async function extendLoanAction(assetId: string, loanId: string, _: FormState, formData: FormData): Promise<FormState> {
  const due = String(formData.get("dueAt") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return { fieldErrors: { dueAt: ["Pick a date."] } };
  const loan = await db.assetLoan.findUnique({ where: { id: loanId }, select: { assetId: true } });
  if (loan?.assetId !== assetId) return { error: "That loan does not belong to this asset." };
  return simple(assetId, "edit", (u) => extendLoan(loanId, loanDueAt(due, zoneOf(u)) ?? new Date(Number.NaN), { ...actorOf(u), timeZone: zoneOf(u) }), "Loan extended.");
}

export async function returnLoanAction(assetId: string, loanId: string): Promise<FormState> {
  const loan = await db.assetLoan.findUnique({ where: { id: loanId }, select: { assetId: true } });
  if (loan?.assetId !== assetId) return { error: "That loan does not belong to this asset." };
  return simple(assetId, "edit", (u) => returnLoan(loanId, actorOf(u)), "Loan returned.");
}

export async function trashAssetAction(id: string): Promise<FormState> {
  const r = await simple(id, "delete", (u) => trashAsset(id, actorOf(u)), "Moved to trash.");
  if (r?.error) return r;
  redirect("/assets");
}

export async function restoreAssetAction(id: string): Promise<FormState> {
  const user = await requireUser();
  const scope = assetWhereFor(user, "delete");
  if (!scope || !(await db.asset.findFirst({ where: { ...scope, isDeleted: true, id }, select: { id: true } }))) return { error: "You cannot restore this asset." };
  await restoreAsset(id, actorOf(user));
  revalidatePath("/assets");
  redirect(`/assets/${id}`);
}

// Import ----------------------------------------------------------------------------

export type ImportState =
  | { error?: string; rows?: { line: number; name: string; tag: string | null; existing: boolean; errors: string[] }[]; total?: number; done?: { created: number; updated: number } }
  | undefined;

/** "check" validates and previews; "import" validates again and writes every row or none. */
export async function importAssets(_: ImportState, formData: FormData): Promise<ImportState> {
  const user = await requireUser();
  if (!can(user, "assets", "create") || !can(user, "assets", "edit")) return { error: "You cannot import assets." };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > 5 * 1024 * 1024) return { error: "The file is larger than 5 MB." };
  const { rows, error } = await validateImport(await file.text(), user);
  if (error) return { error };
  const preview = (list: ImportRow[]) =>
    list.slice(0, 200).map((r) => ({ line: r.line, name: r.input.name, tag: r.input.tag ?? null, existing: Boolean(r.existingId), errors: r.errors }));
  const bad = rows.filter((r) => r.errors.length);
  if (formData.get("intent") !== "import" || bad.length) {
    return { rows: preview(bad.length ? bad : rows), total: rows.length, error: bad.length ? `${bad.length} row(s) need fixing. Nothing was imported.` : undefined };
  }
  try {
    const done = await applyImport(rows, actorOf(user), { acknowledge: formData.get("acknowledge") === "on" });
    await recordImportRun("assets", file.name, rows.length, done.created, done.updated, user.id);
    revalidatePath("/assets");
    return { done, total: rows.length };
  } catch (err) {
    if (err instanceof AssetError) return { error: `${err.message} Nothing was imported.` };
    throw err;
  }
}

const BULK_VERB: Record<BulkInput["op"], string> = { assign: "assigned", return: "returned", site: "moved", department: "moved", state: "updated" };

export async function bulkAssetAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "assets", "edit")) return { error: "You cannot change assets." };
  const s = (k: string) => String(formData.get(k) ?? "").trim();
  const op = s("op");
  if (op === "group") {
    if (!s("bulkGroupId")) return { error: "Choose a group." };
    try {
      const r = await addToGroup(user, s("bulkGroupId"), formData.getAll("ids").map(String), actorOf(user));
      if (!r.added && !r.already && !r.skipped) return { error: "Select at least one asset." };
      revalidatePath("/assets");
      const parts = [`${r.added} added to the group.`, r.already ? `${r.already} already in it.` : "", r.skipped ? `${r.skipped} not changed: you cannot edit them.` : ""];
      return r.skipped ? { error: parts.filter(Boolean).join(" ") } : { ok: true, message: parts.filter(Boolean).join(" ") };
    } catch (err) {
      if (err instanceof GroupError) return { error: err.message };
      throw err;
    }
  }
  // Phase 407: "Add to the CMDB" makes CIs, so it also takes the right to add them (the menu shows
  // with the edit right alone); each asset is read again inside the edit scope (addAssetsToCmdb).
  if (op === "cmdb") {
    if (!can(user, "assets", "create")) return { error: "You cannot add assets to the CMDB." };
    try {
      const r = await addAssetsToCmdb(user, formData.getAll("ids"), s("bulkCiTypeId"), { id: user.id, name: user.name, type: "user" });
      revalidatePath("/assets");
      revalidatePath("/cmdb");
      const message = markSummary(r);
      return r.skipped || r.failed.length ? { error: [message, ...markNotes(r)].join(" ") } : { ok: true, message };
    } catch (err) {
      if (err instanceof CmdbError) return { error: err.fieldErrors?.ciTypeId?.[0] ?? err.message };
      throw err;
    }
  }
  const parsed = BulkSchema.safeParse({ op, userId: s("bulkUserId"), siteId: s("bulkSiteId") || null, departmentId: s("bulkDepartmentId") || null, stateId: s("bulkStateId") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Choose what to do." };
  try {
    const result = await bulkUpdateAssets(user, formData.getAll("ids").map(String), parsed.data, actorOf(user));
    revalidatePath("/assets");
    const message = bulkSummary(BULK_VERB[parsed.data.op], result);
    return result.failed.length || result.skipped ? { error: message } : { ok: true, message };
  } catch (err) {
    if (err instanceof BulkError) return { error: err.message };
    throw err;
  }
}

export async function copyAssetAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  // SEC-22: copying is a console action, a technician's only, whatever rights a role grants.
  if (user.userType !== "TECHNICIAN" || !(await guard(user, id, "view")) || !can(user, "assets", "create")) return { error: "You cannot copy this asset." };
  const names = String(formData.get("names") ?? "").split(/\r?\n/);
  let made: { id: string }[];
  try {
    made = await copyAsset(id, names, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/assets");
  redirect(made.length === 1 ? `/assets/${made[0].id}` : "/assets");
}

export async function setLoanableAction(id: string, loanable: boolean): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "edit"))) return { error: "You cannot edit this asset." };
  try {
    await setAssetLoanable(id, loanable, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/assets/${id}`);
  return { ok: true, message: loanable ? "Marked as loanable." : "No longer loanable." };
}

export async function emailAssetUserAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "edit"))) return { error: "You cannot edit this asset." };
  try {
    await emailAssetUser(id, { subject: String(formData.get("subject") ?? ""), message: String(formData.get("message") ?? "") }, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/assets/${id}`);
  return { ok: true, message: "Email queued." };
}
