"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/lib/form";
import { saveAccess, takeAccess } from "@/lib/vault/access";
import type { AccessLevel } from "@/lib/vault/levels";
import { VaultError } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";

const isId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9]{1,40}$/.test(id);

async function giver() {
  const { actor, canGive } = await requireVault("view");
  if (!canGive) redirect("/forbidden");
  return actor;
}

/** Gives access (`userId` null: the person is chosen on the form) or changes it. */
export async function saveAccessAction(userId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const actor = await giver();
  const id = userId ?? String(formData.get("userId") ?? "");
  if (!isId(id)) return { error: "Check the highlighted fields.", fieldErrors: { userId: ["Choose a technician."] } };
  const ids = (name: string) => formData.getAll(name).filter(isId).slice(0, 2000);
  try {
    await saveAccess(actor, { userId: id, level: String(formData.get("level") ?? "") as AccessLevel, allSites: formData.get("where") === "all", customerIds: ids("customer"), siteIds: ids("site") });
  } catch (err) {
    if (err instanceof VaultError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/passwords", "layout");
  revalidatePath("/admin/password-manager", "layout");
  if (!userId) redirect("/admin/password-manager");
  return { ok: true, message: "Saved. It counts from now." };
}

export async function takeAccessAction(userId: string): Promise<FormState> {
  const actor = await giver();
  if (!isId(userId)) return { error: "This person no longer exists." };
  try {
    await takeAccess(actor, userId);
  } catch (err) {
    if (err instanceof VaultError) return { error: err.message };
    throw err;
  }
  revalidatePath("/passwords", "layout");
  revalidatePath("/admin/password-manager", "layout");
  return undefined;
}
