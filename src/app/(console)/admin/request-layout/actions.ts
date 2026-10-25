"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { requestLayoutFromForm } from "@/lib/request-layout";
import { saveOrgRequestLayout } from "@/lib/request-layout-store";
import { getSetting } from "@/lib/settings";

export async function saveOrgRequestLayoutAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const layout = requestLayoutFromForm((name) => (formData.get(name) as string | null) ?? null);
  await saveOrgRequestLayout(layout, formData.get("allowPersonal") === "on", admin.id);
  revalidatePath("/admin/request-layout");
  revalidatePath("/requests", "layout");
  return { ok: true, message: "Layout saved." };
}

/** Back to the standard page; the personal-layout switch stays as it is. */
export async function resetOrgRequestLayoutAction(): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  await saveOrgRequestLayout(null, (await getSetting("requestLayout")).allowPersonal, admin.id);
  revalidatePath("/admin/request-layout");
  revalidatePath("/requests", "layout");
  return { ok: true };
}
