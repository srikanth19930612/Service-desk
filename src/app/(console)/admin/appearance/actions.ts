"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { navLayoutFromForm } from "@/lib/nav-tabs";
import { saveSetting } from "@/lib/settings";

export async function saveOrgTabs(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.organization");
  const layout = navLayoutFromForm(formData);
  await saveSetting("navigation", layout);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.navigation", changes: layout });
  revalidatePath("/", "layout");
  return { ok: true, message: "Tabs saved." };
}
