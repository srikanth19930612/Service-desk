"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { parseForm, type FormState } from "@/lib/form";
import { InstanceError, InstanceSchema, saveInstance } from "@/lib/instance";

export async function saveInstanceAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.organization");
  const parsed = parseForm(InstanceSchema, formData);
  if (!parsed.ok) return parsed.state;
  const file = formData.get("logo");
  const logo = file instanceof File && file.size > 0 ? { name: file.name, data: new Uint8Array(await file.arrayBuffer()) } : null;
  try {
    await saveInstance(parsed.data, logo, formData.get("removeLogo") === "on", admin.id);
  } catch (err) {
    if (err instanceof InstanceError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  // The name and logo show on every page.
  revalidatePath("/", "layout");
  return { ok: true, message: "Instance settings saved." };
}
