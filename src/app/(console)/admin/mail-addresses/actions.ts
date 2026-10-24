"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { addMailAddress, MailServerError, removeMailAddress } from "@/lib/mail/server";

const PATHS = ["/admin/mail-addresses", "/admin/mail-server"];

export async function addMailAddressAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  try {
    await addMailAddress(String(formData.get("address") ?? ""), admin.id);
  } catch (err) {
    if (err instanceof MailServerError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  PATHS.forEach((p) => revalidatePath(p));
  return { ok: true, message: "Address added." };
}

export async function removeMailAddressAction(address: string): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  try {
    await removeMailAddress(address, admin.id);
  } catch (err) {
    if (err instanceof MailServerError) return { error: err.message };
    throw err;
  }
  PATHS.forEach((p) => revalidatePath(p));
  return { ok: true };
}
