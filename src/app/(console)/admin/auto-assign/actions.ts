"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { formToObject, type FormState } from "@/lib/form";
import { unknownCustomFieldError } from "@/lib/requests/criteria-fields";
import { saveSetting, SETTINGS } from "@/lib/settings";

export async function saveAutoAssign(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const raw = formToObject(formData);
  let excludeCriteria: unknown;
  try {
    excludeCriteria = JSON.parse(String(raw.excludeCriteria ?? "{}"));
  } catch {
    excludeCriteria = undefined;
  }
  const ids = raw.excludeTechnicianIds;
  const parsed = SETTINGS.autoAssign.safeParse({
    enabled: raw.enabled === "on",
    appliesTo: raw.appliesTo,
    model: raw.model,
    onCreate: raw.onCreate === "on",
    onUpdate: raw.onUpdate === "on",
    considerAvailability: raw.considerAvailability === "on",
    excludeTechnicianIds: (Array.isArray(ids) ? ids : ids ? [ids] : []).map(String),
    excludeCriteria,
  });
  if (!parsed.success) {
    const fe = z.flattenError(parsed.error).fieldErrors as Record<string, string[]>;
    if (fe.excludeCriteria) fe.excludeCriteria = ["Every condition needs a value."];
    return { fieldErrors: fe };
  }
  const unknown = await unknownCustomFieldError(parsed.data.excludeCriteria);
  if (unknown) return { fieldErrors: { excludeCriteria: [unknown] } };
  await saveSetting("autoAssign", parsed.data);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.autoAssign", changes: parsed.data });
  revalidatePath("/admin/auto-assign");
  return { ok: true, message: "Auto-assign settings saved." };
}
