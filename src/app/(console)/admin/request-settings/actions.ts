"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { formToObject, type FormState } from "@/lib/form";
import { setNextRequestNumber } from "@/lib/requests/request-numbering-data";
import { saveSetting, SETTINGS, type SettingKey } from "@/lib/settings";
import * as z from "zod";

/** Phase 250: the reference's "Request ID starts with": the number the next request gets, only forward. */
export async function saveNextRequestNumber(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const result = await setNextRequestNumber(String(formData.get("nextNumber") ?? ""));
  if ("error" in result) return { fieldErrors: { nextNumber: [result.error] } };
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.requestNumbers", changes: { next: result.next } });
  revalidatePath("/admin/request-settings");
  return { ok: true, message: `The next request will be number ${result.next}.` };
}

/** Converts form strings to the types the setting schema expects (checkboxes, numbers, nulls). */
function coerce(key: SettingKey, raw: Record<string, unknown>) {
  const shape = (SETTINGS[key] as z.ZodObject).shape as Record<string, z.ZodType>;
  const out: Record<string, unknown> = {};
  for (const [field, schema] of Object.entries(shape)) {
    const v = raw[field];
    const def = schema.safeParse(undefined);
    const sample = def.success ? def.data : undefined;
    if (typeof sample === "boolean") out[field] = v === "on";
    // Object settings (conditions from the criteria editor) arrive as JSON text.
    else if (sample && typeof sample === "object" && !Array.isArray(sample) && typeof v === "string") {
      try {
        out[field] = JSON.parse(v);
      } catch {
        out[field] = v;
      }
    }
    else if (typeof sample === "number") out[field] = v === undefined || v === "" ? undefined : Number(v);
    else if (v === "") out[field] = schema.safeParse(null).success ? null : "";
    else if (v !== undefined) out[field] = v;
  }
  return out;
}

export async function saveSettingsForm(key: "requests" | "closure" | "approvals" | "portal" | "survey" | "solutions" | "itsm" | "assets" | "operations" | "appearance", _: FormState, formData: FormData): Promise<FormState> {
  // Solutions have their own page and action (Setup > Solution configuration).
  if (key === "solutions") return { error: "Use Setup > Solution configuration." };
  const portalArea = key === "portal" || key === "survey";
  const admin = await requireAdmin(portalArea ? "admin.portal" : key === "assets" || key === "operations" ? "admin.assets" : key === "appearance" ? "admin.organization" : "admin.helpdesk");
  const schema = SETTINGS[key] as z.ZodType;
  const parsed = schema.safeParse(coerce(key, formToObject(formData)));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  await saveSetting(key, parsed.data as never);
  await audit({ actorId: admin.id, action: "update", entityType: `Setting.${key}`, changes: parsed.data as object });
  if (key === "appearance") revalidatePath("/", "layout");
  revalidatePath(portalArea ? "/admin/portal-settings" : key === "itsm" ? "/admin/itsm-settings" : key === "assets" ? "/admin/asset-settings" : key === "operations" ? "/admin/operations-settings" : "/admin/request-settings");
  return { ok: true, message: "Settings saved." };
}
