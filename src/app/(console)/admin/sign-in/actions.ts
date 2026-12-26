"use server";

import { revalidatePath } from "next/cache";
import { GUID } from "@/lib/auth/entra";
import { EntraSettingsError, saveEntraSignIn } from "@/lib/auth/entra-settings";
import { runEntraSync } from "@/lib/auth/entra-sync";
import { audit } from "@/lib/audit";
import { getSetting, saveSetting } from "@/lib/settings";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";

/** Setup > Sign in with Microsoft (Phase 162). */
export async function saveEntraSignInAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const text = (k: string) => String(formData.get(k) ?? "").trim();
  try {
    await saveEntraSignIn(
      {
        enabled: formData.get("enabled") === "on",
        tenant: text("tenant"),
        clientId: text("clientId"),
        secret: String(formData.get("secret") ?? ""),
        createUsers: formData.get("createUsers") === "on",
        passwordSignIn: text("passwordSignIn") === "admins" ? "admins" : "everyone",
      },
      admin.id,
    );
  } catch (err) {
    if (err instanceof EntraSettingsError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/admin/sign-in");
  revalidatePath("/login");
  return { ok: true, message: "Sign-in settings saved." };
}

/** Phase 163: the user sync's settings. */
export async function saveEntraSyncAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const groupId = String(formData.get("groupId") ?? "").trim().toLowerCase();
  if (groupId && !GUID.test(groupId)) return { error: "Check the highlighted fields.", fieldErrors: { groupId: ["Enter the group's object ID (a GUID), or leave it empty for everyone."] } };
  const next = {
    daily: formData.get("daily") === "on",
    groupId,
    createUsers: formData.get("createUsers") === "on",
    updateProfiles: formData.get("updateProfiles") === "on",
    turnOffLeavers: formData.get("turnOffLeavers") === "on",
    // Phase 480.
    managers: formData.get("managers") === "on",
    createDepartments: formData.get("createDepartments") === "on",
    sites: formData.get("sites") === "on",
  };
  if (next.daily && !(await getSetting("entraSignIn")).secret) return { error: "Fill in the tenant, the application and its secret above first: the sync uses the same app." };
  await saveSetting("entraSync", next);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.entraSync", changes: next });
  revalidatePath("/admin/sign-in");
  return { ok: true, message: "Sync settings saved." };
}

/** Phase 163: "Sync now". */
export async function runEntraSyncAction(): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  try {
    const r = await runEntraSync({ actorId: admin.id });
    revalidatePath("/admin/sign-in");
    if ("notRun" in r) return { error: r.notRun === "secret" ? "The client secret cannot be opened. Enter it again above." : "Fill in the tenant, the application and its secret above first." };
    return { ok: true, message: `Synced ${r.fetched} Entra users: ${r.created} added, ${r.linked} linked, ${r.updated} updated, ${r.turnedOff} turned off${r.managers ? `, ${r.managers} managers filled in or changed` : ""}${r.departmentsMade ? `, ${r.departmentsMade} departments made` : ""}.` };
  } catch (err) {
    revalidatePath("/admin/sign-in");
    return { error: String((err as Error).message ?? err).slice(0, 500) };
  }
}
