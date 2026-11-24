"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { levelApproversAfterSave, removedKept } from "@/lib/group-members";
import { dbErrorToState, parseForm, zCheckbox, zText, type FormState } from "@/lib/form";

const Schema = z.object({
  name: zText(80),
  minTotal: z.coerce.number({ error: "Enter an amount." }).min(0, { error: "Zero or more." }).max(1_000_000_000),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  isActive: zCheckbox,
});

const LIST = "/admin/purchase-approvals";

export async function saveApprovalLevel(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.assets");
  const parsed = parseForm(Schema, formData);
  if (!parsed.ok) return parsed.state;
  // Approvers ticked must be active technicians; anything else posted is dropped. Phase 283: those
  // the form did not list (switched off, or whose role no longer approves) stay.
  const asked = [...new Set(formData.getAll("approverIds").map(String))];
  const stored = id ? ((await db.purchaseApprovalLevel.findUnique({ where: { id }, select: { approverIds: true } }))?.approverIds ?? []) : [];
  // Phase 310: kept approvers the person ticked Remove for go.
  const data = { ...parsed.data, minTotal: parsed.data.minTotal.toFixed(2), approverIds: await levelApproversAfterSave(db, stored, asked, removedKept(formData)) };
  try {
    const row = id ? await db.purchaseApprovalLevel.update({ where: { id }, data }) : await db.purchaseApprovalLevel.create({ data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "PurchaseApprovalLevel", entityId: row.id, changes: { name: data.name, minTotal: data.minTotal } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(LIST);
  redirect(LIST);
}

export async function deleteApprovalLevel(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.assets");
  // Orders already submitted keep the steps they were given.
  await db.purchaseApprovalLevel.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "PurchaseApprovalLevel", entityId: id });
  revalidatePath(LIST);
  redirect(LIST);
}
