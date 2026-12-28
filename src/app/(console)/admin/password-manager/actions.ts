"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { confirmKeySaved } from "@/lib/vault/key-saved";

/** Phase 512: an administrator says the vault key is kept in two places away from the server. The key itself never comes here. */
export async function confirmKeySavedAction(): Promise<FormState> {
  const { user, scope } = await requirePermission("admin.users", "manage");
  if (scope !== "ALL") redirect("/forbidden");
  await confirmKeySaved({ id: user.id, name: user.name });
  revalidatePath("/admin/password-manager");
  revalidatePath("/passwords");
  return undefined;
}
