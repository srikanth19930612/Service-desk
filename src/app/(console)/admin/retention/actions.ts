"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { type FormState } from "@/lib/form";
import { saveRetentionSettings } from "@/lib/retention";

/** Phase 381: how long the clean-ups keep the trash, bell notifications and the System log. */
export async function saveRetention(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const result = await saveRetentionSettings(
    {
      trashDays: String(formData.get("trashDays") ?? ""),
      notificationReadDays: String(formData.get("notificationReadDays") ?? ""),
      notificationUnreadDays: String(formData.get("notificationUnreadDays") ?? ""),
      systemLogDays: String(formData.get("systemLogDays") ?? ""),
      confirm: formData.get("confirmDelete") === "on",
    },
    admin,
  );
  if (!result.ok) {
    if ("confirm" in result) return { error: "The shorter periods would delete what is already older. Tick the box below to save anyway.", fieldErrors: { shorten: result.confirm } };
    return { error: "Check the highlighted fields.", fieldErrors: result.fieldErrors };
  }
  for (const path of ["/admin/retention", "/admin/system-log", "/contracts", "/projects", "/purchases"]) revalidatePath(path);
  return { ok: true, message: "Data retention saved. The next clean-ups use these periods." };
}
