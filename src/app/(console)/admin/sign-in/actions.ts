"use server";

import { revalidatePath } from "next/cache";
import { EntraSettingsError, saveEntraSignIn } from "@/lib/auth/entra-settings";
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
