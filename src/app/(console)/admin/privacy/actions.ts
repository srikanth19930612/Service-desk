"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { personOutOfReach } from "@/lib/auth/rights-ceiling";
import { requireAdmin } from "@/lib/auth/session";
import { parseForm, zCheckbox, zIdList, type FormState } from "@/lib/form";
import { anonymizeUser, PrivacyError, savePrivacySettings } from "@/lib/privacy/anonymize-data";
import { savePrivacyNotice } from "@/lib/privacy/notice-data";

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

const NoticeSchema = z.object({
  enabled: zCheckbox,
  title: z.string().trim().max(120, { error: "Up to 120 characters." }).optional(),
  text: z.string().max(20_000, { error: "Up to 20,000 characters." }).optional(),
  askTechnicians: zCheckbox,
  askRequesters: zCheckbox,
  askAgain: zCheckbox,
});

/** Phase 418: Setup > Privacy settings, the privacy notice people acknowledge. */
export async function saveNotice(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const parsed = parseForm(NoticeSchema, formData);
  if (!parsed.ok) return parsed.state;
  const text = (parsed.data.text ?? "").trim();
  if (parsed.data.enabled && !text) return { fieldErrors: { text: ["Write the notice before switching it on."] } };
  if (parsed.data.enabled && !parsed.data.askTechnicians && !parsed.data.askRequesters) return { fieldErrors: { askTechnicians: ["Choose who is asked to acknowledge it."] } };
  const { notice, raised } = await savePrivacyNotice({ enabled: parsed.data.enabled, title: parsed.data.title ?? "", text, askTechnicians: parsed.data.askTechnicians, askRequesters: parsed.data.askRequesters, askAgain: parsed.data.askAgain }, admin.id);
  revalidatePath("/admin/privacy");
  revalidatePath("/privacy-notice");
  return { ok: true, message: !notice.enabled ? "Saved. The notice is off." : raised ? `Saved as version ${notice.version}. Everyone who is asked sees it at their next visit.` : "Saved." };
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
