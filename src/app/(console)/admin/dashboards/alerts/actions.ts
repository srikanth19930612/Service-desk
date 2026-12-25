"use server";

// Phase 387: Setup > Dashboards > Alert levels.
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { DASHBOARDS_ADMIN_AREA } from "@/lib/dashboard-defaults";
import { saveAlertLevels } from "@/lib/dashboards/alerts";
import { type FormState } from "@/lib/form";

export async function saveAlertLevelsAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(DASHBOARDS_ADMIN_AREA);
  const result = await saveAlertLevels((name) => {
    const v = formData.get(name);
    return typeof v === "string" ? v : null;
  }, admin);
  if (!result.ok) return { error: result.error };
  revalidatePath("/dashboard");
  revalidatePath("/admin/dashboards/alerts");
  return { ok: true, message: "Alert levels saved. The Helpdesk dashboard shows a number past its level as an alert." };
}
