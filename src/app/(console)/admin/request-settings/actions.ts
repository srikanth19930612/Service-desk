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

/**
 * SEC-20: the settings this shared save may write, each with the Setup right its own page needs.
 * The key is bound in the page, but a bound argument is not sealed: the browser can send any key.
 * Without this list, "Helpdesk settings" could overwrite two-factor, mail, Microsoft sign-in,
 * backups or retention. Every other setting has its own page and action.
 */
const SHARED_SAVE_RIGHTS = new Map<string, string>([
  ["requests", "admin.helpdesk"],
  ["closure", "admin.helpdesk"],
  ["approvals", "admin.helpdesk"],
  ["itsm", "admin.helpdesk"],
  ["portal", "admin.portal"],
  ["survey", "admin.portal"],
  ["assets", "admin.assets"],
  ["operations", "admin.assets"],
  ["appearance", "admin.organization"],
  ["fileRules", "admin.users"],
  ["signInRules", "admin.users"],
]);

type SharedSaveKey = "requests" | "closure" | "approvals" | "portal" | "survey" | "solutions" | "itsm" | "assets" | "operations" | "appearance" | "fileRules" | "signInRules";

export async function saveSettingsForm(key: SharedSaveKey, _: FormState, formData: FormData): Promise<FormState> {
  // Solutions have their own page and action (Setup > Solution configuration).
  if (key === "solutions") return { error: "Use Setup > Solution configuration." };
  const right = SHARED_SAVE_RIGHTS.get(key);
  if (!right) return { error: "These settings are saved on their own page." };
  const portalArea = key === "portal" || key === "survey";
  const admin = await requireAdmin(right);
  const schema = SETTINGS[key] as z.ZodType;
  const parsed = schema.safeParse(coerce(key, formToObject(formData)));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  await saveSetting(key, parsed.data as never);
  await audit({ actorId: admin.id, action: "update", entityType: `Setting.${key}`, changes: parsed.data as object });
  if (key === "appearance") revalidatePath("/", "layout");
  if (key === "fileRules" || key === "signInRules") revalidatePath("/admin/sign-in-rules");
  else revalidatePath(portalArea ? "/admin/portal-settings" : key === "itsm" ? "/admin/itsm-settings" : key === "assets" ? "/admin/asset-settings" : key === "operations" ? "/admin/operations-settings" : "/admin/request-settings");
  return { ok: true, message: "Settings saved." };
}
