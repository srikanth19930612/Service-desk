"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { parseForm, zCheckbox, type FormState } from "@/lib/form";
import { saveSetting } from "@/lib/settings";

const DelegationSchema = z.object({
  enabled: zCheckbox,
  technicians: zCheckbox,
  requesters: zCheckbox,
  originalApproverActs: zCheckbox,
  /** Phase 258: Delegate Request Ownership. */
  requestOwnership: z.enum(["none", "unassign"]).default("none"),
  requestBasedOn: z.enum(["created", "due", "assignment"]).default("created"),
});

/** Phase 257: Setup > Automation > Delegation. */
export async function saveDelegationSettings(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const parsed = parseForm(DelegationSchema, formData);
  if (!parsed.ok) return parsed.state;
  await saveSetting("delegation", parsed.data);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.delegation", changes: parsed.data });
  revalidatePath("/admin/delegation");
  revalidatePath("/account");
  return { ok: true, message: "Delegation settings saved." };
}
