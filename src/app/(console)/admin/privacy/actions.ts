"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { personOutOfReach } from "@/lib/auth/rights-ceiling";
import { requireAdmin } from "@/lib/auth/session";
import { parseForm, zCheckbox, zIdList, type FormState } from "@/lib/form";
import { anonymizeUser, PrivacyError, savePrivacySettings } from "@/lib/privacy/anonymize-data";

const PrivacySchema = z.object({
  anonymize: zCheckbox,
  requestFieldIds: zIdList,
  userFieldIds: zIdList,
  questionRefs: zIdList,
});

/** Phase 252: Setup > Privacy settings. */
export async function savePrivacy(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const parsed = parseForm(PrivacySchema, formData);
  if (!parsed.ok) return parsed.state;
  await savePrivacySettings(parsed.data, admin.id);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.privacy", changes: parsed.data });
  revalidatePath("/admin/privacy");
  return { ok: true, message: "Privacy settings saved." };
}

const AnonymizeSchema = z.object({
  name: z.string().trim().max(120, { error: "Up to 120 characters." }).optional(),
  confirm: zCheckbox,
});

/** Phase 252: anonymizes a person (Technicians / Requesters > the person). */
export async function anonymizePerson(userId: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const parsed = parseForm(AnonymizeSchema, formData);
  if (!parsed.ok) return parsed.state;
  if (!parsed.data.confirm) return { fieldErrors: { confirm: ["Tick the box to confirm: this cannot be undone."] } };
  // SEC-33: erasing someone with rights the editor lacks is out of their reach too.
  const outOfReach = await personOutOfReach(userId, admin.grants);
  if (outOfReach) return { error: outOfReach };
  try {
    const { requests } = await anonymizeUser(userId, admin, parsed.data.name);
    revalidatePath(`/admin/users/${userId}`);
    revalidatePath("/admin/users");
    return { ok: true, message: `Anonymized. Personal information was erased from ${requests} ${requests === 1 ? "request" : "requests"}.` };
  } catch (err) {
    if (err instanceof PrivacyError) return { error: err.message };
    throw err;
  }
}
