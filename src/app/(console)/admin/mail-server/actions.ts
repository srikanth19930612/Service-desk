"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { checkMailServers, MailServerError, saveMailServer } from "@/lib/mail/server";

export async function saveMailServerAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  try {
    await saveMailServer(
      {
        replyBackName: String(formData.get("replyBackName") ?? ""),
        replyTo: String(formData.get("replyTo") ?? ""),
        acceptUnknownSenders: formData.get("acceptUnknownSenders") === "on",
        disableEmailRequests: formData.get("disableEmailRequests") === "on",
      },
      admin.id,
    );
  } catch (err) {
    if (err instanceof MailServerError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/admin/mail-server");
  revalidatePath("/admin/request-settings");
  return { ok: true, message: "Mail server settings saved." };
}

export async function checkMailServersAction(): Promise<FormState> {
  await requireAdmin("admin.helpdesk");
  const { ok, lines } = await checkMailServers();
  return ok ? { ok: true, message: lines.join(" ") } : { error: lines.join(" ") };
}
