"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zText, type FormState } from "@/lib/form";
import { isLifeCycleField } from "@/lib/requests/life-cycle";

const Schema = z.object({
  name: zText(80),
  description: z.string().trim().max(500).optional().transform((v) => v || null),
  isActive: zCheckbox,
});

const LIST = "/admin/life-cycles";

export async function saveLifeCycle(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const parsed = parseForm(Schema, formData);
  if (!parsed.ok) return parsed.state;
  let rowId: string;
  try {
    const row = id ? await db.lifeCycle.update({ where: { id }, data: parsed.data }) : await db.lifeCycle.create({ data: parsed.data });
    rowId = row.id;
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "LifeCycle", entityId: row.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(LIST);
  // A new cycle opens so its moves can be added.
  if (!id) redirect(`${LIST}/${rowId}`);
  return { ok: true, message: "Saved." };
}

export async function deleteLifeCycle(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  // Templates using it fall back to free status changes.
  await db.lifeCycle.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "LifeCycle", entityId: id });
  revalidatePath(LIST);
  redirect(LIST);
}

export async function addTransition(lifeCycleId: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const from = String(formData.get("fromStatusId") ?? "");
  const to = String(formData.get("toStatusId") ?? "");
  const errors: Record<string, string[]> = {};
  if (!from) errors.fromStatusId = ["Choose a status."];
  if (!to) errors.toStatusId = ["Choose a status."];
  if (from && from === to) errors.toStatusId = ["Choose a different status."];
  if (Object.keys(errors).length) return { fieldErrors: errors };
  const statuses = await db.status.count({ where: { id: { in: [from, to] } } });
  if (statuses !== 2) return { error: "Choose existing statuses." };
  const requiredFields = [...new Set(formData.getAll("requiredFields").map(String))].filter(isLifeCycleField);
  const askedGroups = [...new Set(formData.getAll("groupIds").map(String))];
  const groups = askedGroups.length ? await db.technicianGroup.findMany({ where: { id: { in: askedGroups } }, select: { id: true } }) : [];
  const data = { fromStatusId: from, toStatusId: to, requiredFields, groupIds: groups.map((g) => g.id), onlyAssignee: formData.get("onlyAssignee") === "on" };
  try {
    // Adding the same move again replaces its conditions.
    const row = await db.lifeCycleTransition.upsert({
      where: { lifeCycleId_fromStatusId_toStatusId: { lifeCycleId, fromStatusId: from, toStatusId: to } },
      create: { lifeCycleId, ...data },
      update: data,
    });
    await audit({ actorId: admin.id, action: "update", entityType: "LifeCycle", entityId: lifeCycleId, changes: { transition: row.id, ...data } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(`${LIST}/${lifeCycleId}`);
  return { ok: true, message: "Move saved." };
}

export async function removeTransition(lifeCycleId: string, transitionId: string): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  await db.lifeCycleTransition.deleteMany({ where: { id: transitionId, lifeCycleId } });
  await audit({ actorId: admin.id, action: "update", entityType: "LifeCycle", entityId: lifeCycleId, changes: { removedTransition: transitionId } });
  revalidatePath(`${LIST}/${lifeCycleId}`);
  return { ok: true };
}
