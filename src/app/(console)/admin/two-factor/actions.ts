"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { TWO_FACTOR_RULES, type TwoFactorRule } from "@/lib/auth/two-factor-rule";
import type { FormState } from "@/lib/form";
import { canSealSecrets } from "@/lib/secret-box";
import { getSetting, saveSetting } from "@/lib/settings";

/** Setup > Two-factor sign-in (Phase 164): who must use it. */
export async function saveTwoFactorRule(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const picked = String(formData.get("required") ?? "");
  if (!(picked in TWO_FACTOR_RULES)) return { fieldErrors: { required: ["Pick who must use it."] } };
  const required = picked as TwoFactorRule;
  // Secrets are sealed with the server's key: without it nobody could set the app up.
  if (required !== "none" && !canSealSecrets()) return { error: "Set SETTINGS_SECRET_KEY in the server configuration first: without it no authenticator app can be set up." };
  const before = await getSetting("twoFactor");
  await saveSetting("twoFactor", { required });
  if (before.required !== required) await audit({ actorId: admin.id, action: "settings.two_factor", entityType: "Setting", entityId: "twoFactor", changes: { from: before.required, to: required } });
  revalidatePath("/admin/two-factor");
  return { ok: true, message: "Two-factor sign-in settings saved." };
}
