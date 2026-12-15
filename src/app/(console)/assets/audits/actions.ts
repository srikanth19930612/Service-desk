"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AuditError, closeAudit, markFound, setAskHolders, setItemStatus, startAudit } from "@/lib/assets/audits";
import type { AssetActor } from "@/lib/assets/service";
import { requireUser, type CurrentUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";

const actorOf = (u: CurrentUser): AssetActor => ({ id: u.id, name: u.name, type: "user" });
const fail = (err: unknown): FormState => {
  if (err instanceof AuditError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
};

export async function startAuditAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const s = (k: string) => String(formData.get(k) ?? "").trim() || null;
  let id: string;
  try {
    id = (await startAudit(user, { name: s("name") ?? "", siteId: s("siteId"), groupId: s("groupId"), notes: s("notes"), askHolders: formData.get("askHolders") === "on" }, actorOf(user))).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/assets/audits");
  redirect(`/assets/audits/${id}`);
}

export async function scanAction(auditId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const r = await markFound(user, auditId, String(formData.get("tag") ?? ""), actorOf(user), String(formData.get("place") ?? "").trim() || null);
    revalidatePath(`/assets/audits/${auditId}`);
    return { ok: true, message: r.already ? `${r.asset.tag} was already found.` : `${r.asset.tag} ${r.asset.name}: found${r.unexpected ? " (not expected in this audit)" : ""}.` };
  } catch (err) {
    return fail(err);
  }
}

export async function itemStatusAction(auditId: string, itemId: string, status: "MISSING" | "PENDING"): Promise<FormState> {
  const user = await requireUser();
  try {
    await setItemStatus(user, auditId, itemId, status, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/assets/audits/${auditId}`);
  return { ok: true, message: "Updated." };
}

/** Phase 363: asks the people who hold the audit's assets to confirm them in the portal, or stops asking. */
export async function askHoldersAction(auditId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const on = formData.get("askHolders") === "on";
  try {
    const r = await setAskHolders(user, auditId, on, actorOf(user));
    revalidatePath(`/assets/audits/${auditId}`);
    revalidatePath("/portal/assets");
    if (!r.changed) return { ok: true, message: "Saved." };
    return { ok: true, message: on ? `The holders are asked in the portal${r.told ? `; ${r.told} ${r.told === 1 ? "person was" : "people were"} told` : ""}.` : "The holders are no longer asked." };
  } catch (err) {
    return fail(err);
  }
}

export async function closeAuditAction(auditId: string): Promise<FormState> {
  const user = await requireUser();
  try {
    const r = await closeAudit(user, auditId, actorOf(user));
    revalidatePath(`/assets/audits/${auditId}`);
    return { ok: true, message: `Audit closed; ${r.missing} asset(s) recorded as missing.` };
  } catch (err) {
    return fail(err);
  }
}
