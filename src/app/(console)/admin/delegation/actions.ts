"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, zCheckbox, type FormState } from "@/lib/form";
import { fromLocalInput } from "@/lib/local-time";
import { addRequestBackup, BackupError, endRequestBackup } from "@/lib/requests/request-backup";
import { getSetting, saveSetting } from "@/lib/settings";
import { zoneOf } from "@/lib/time";

const DelegationSchema = z.object({
  enabled: zCheckbox,
  technicians: zCheckbox,
  requesters: zCheckbox,
  originalApproverActs: zCheckbox,
  /** Phase 258: Delegate Request Ownership. */
  requestOwnership: z.enum(["none", "unassign"]).default("none"),
  requestBasedOn: z.enum(["created", "due", "assignment"]).default("created"),
  /** Phase 260: Delegate Approvals. */
  approvals: z.enum(["none", "orgRole"]).default("none"),
  approvalsRoleId: z
    .string()
    .optional()
    .transform((v) => v || null),
  /** Phase 261: ad-hoc delegation of one approval. */
  adHoc: zCheckbox,
});

/** Phase 259: an administrator sets a backup technician for anyone. */
export async function addBackupAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const zone = zoneOf(admin);
  const startsAt = fromLocalInput(String(formData.get("startsAt") ?? ""), zone);
  const endsAt = fromLocalInput(String(formData.get("endsAt") ?? ""), zone);
  const technicianId = String(formData.get("technicianId") ?? "");
  const backupId = String(formData.get("backupId") ?? "");
  const errors: Record<string, string[]> = {};
  if (!technicianId) errors.technicianId = ["Choose a technician."];
  if (!backupId) errors.backupId = ["Choose a technician."];
  if (Number.isNaN(startsAt.getTime())) errors.startsAt = ["Pick a date and time."];
  if (Number.isNaN(endsAt.getTime())) errors.endsAt = ["Pick a date and time."];
  if (Object.keys(errors).length) return { fieldErrors: errors };
  try {
    const { moved } = await addRequestBackup(technicianId, { backupId, startsAt, endsAt, reason: String(formData.get("reason") ?? "").trim().slice(0, 200) || null }, admin.id, true);
    revalidatePath("/admin/delegation");
    return { ok: true, message: moved ? `Backup set. ${moved} open ${moved === 1 ? "request was" : "requests were"} handed over.` : "Backup set." };
  } catch (err) {
    if (err instanceof BackupError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
}

export async function endBackupAction(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  try {
    await endRequestBackup(id, admin.id);
  } catch (err) {
    if (err instanceof BackupError) return { error: err.message };
    throw err;
  }
  revalidatePath("/admin/delegation");
  return { ok: true };
}

/** Phase 257: Setup > Automation > Delegation. */
export async function saveDelegationSettings(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const parsed = parseForm(DelegationSchema, formData);
  if (!parsed.ok) return parsed.state;
  // Phase 260: approvals go to a role only when one is chosen, and only an active one.
  if (parsed.data.approvals === "orgRole") {
    // A technician-group role has no holder for a person, so it could never cover anyone.
    // Phase 295: the role already set may stay once switched off; a new pick must be active.
    const held = (await getSetting("delegation")).approvalsRoleId;
    const role = parsed.data.approvalsRoleId
      ? await db.orgRole.findFirst({ where: { id: parsed.data.approvalsRoleId, level: { not: "GROUP" }, ...(parsed.data.approvalsRoleId === held ? {} : { isActive: true }) }, select: { id: true } })
      : null;
    if (!role) return { fieldErrors: { approvalsRoleId: ["Choose an active organization role."] } };
  }
  await saveSetting("delegation", parsed.data);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.delegation", changes: parsed.data });
  revalidatePath("/admin/delegation");
  revalidatePath("/account");
  return { ok: true, message: "Delegation settings saved." };
}
