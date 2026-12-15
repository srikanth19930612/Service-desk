"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { requestBackupNow, saveBackupSettings } from "@/lib/backups/service";
import { type FormState } from "@/lib/form";

/** Phase 366: the schedule, the days kept and the folder. */
export async function saveBackups(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const result = await saveBackupSettings(
    {
      enabled: formData.get("enabled") === "on",
      frequency: String(formData.get("frequency") ?? "") as "daily" | "weekly",
      weekdays: formData.getAll("weekdays").map(String),
      time: String(formData.get("time") ?? ""),
      keepDays: String(formData.get("keepDays") ?? ""),
      folder: String(formData.get("folder") ?? ""),
      offsite: formData.get("offsite") === "on",
      offsiteAccount: String(formData.get("offsiteAccount") ?? ""),
      offsiteContainer: String(formData.get("offsiteContainer") ?? ""),
    },
    admin,
  );
  if (!result.ok) return { error: "Check the highlighted fields.", fieldErrors: result.fieldErrors };
  revalidatePath("/admin/backups");
  revalidatePath("/admin/system-status");
  return { ok: true, message: result.settings.enabled ? "Backup settings saved. Backups run on this schedule." : "Backup settings saved. Scheduled backups are off." };
}

/** Phase 366: a backup now, made by the server's backup timer within five minutes. */
export async function backUpNow(_: FormState, _formData: FormData): Promise<FormState> {
  void _formData;
  const admin = await requireAdmin("admin.data");
  const result = await requestBackupNow(admin);
  if (!result.ok) return { error: result.error };
  revalidatePath("/admin/backups");
  return { ok: true, message: "Backup asked for. The server starts it within five minutes." };
}
