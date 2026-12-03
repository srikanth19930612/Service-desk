"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { keepUndrawn, removedKept, saveGroupMembers } from "@/lib/group-members";
import { dbErrorToState, parseForm, zCheckbox, zIdList, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";

const GroupSchema = z.object({
  name: zText(),
  description: zOptionalText(),
  email: z.union([z.email({ error: "Enter a valid email address." }), z.literal("")]).optional().transform((v) => v || null),
  siteId: zOptionalId,
  isActive: zCheckbox,
  memberIds: zIdList,
  notifyNew: zCheckbox,
  notifyNewIds: zIdList,
  notifyUpdated: zCheckbox,
  notifyUpdatedIds: zIdList,
  notifyUnpicked: zCheckbox,
  notifyUnpickedIds: zIdList,
  unpickedDays: z.coerce.number().int().min(0).max(30).default(0),
  unpickedHours: z.coerce.number().int().min(0).max(23).default(0),
  unpickedMinutes: z.coerce.number().int().min(0).max(59).default(0),
});

export async function saveTechnicianGroup(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const parsed = parseForm(GroupSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { memberIds, unpickedDays, unpickedHours, unpickedMinutes, ...rest } = parsed.data;
  const unpickedAfterMinutes = unpickedDays * 1440 + unpickedHours * 60 + unpickedMinutes;
  if (rest.notifyUnpicked && unpickedAfterMinutes < 1) return { fieldErrors: { unpickedMinutes: ["Say how long a request may wait unpicked."] } };
  const data = { ...rest, unpickedAfterMinutes: Math.max(1, unpickedAfterMinutes) };
  try {
    const group = await db.$transaction(async (tx) => {
      const before = id ? await tx.technicianGroup.findUnique({ where: { id }, select: { notifyNewIds: true, notifyUpdatedIds: true, notifyUnpickedIds: true } }) : null;
      const g = id ? await tx.technicianGroup.update({ where: { id }, data }) : await tx.technicianGroup.create({ data });
      // Phase 279: members the form did not list (inactive technicians) stay, and so do their places
      // in the lists to notify, which list only active technicians too.
      // Phase 310: unless the person ticked Remove beside them (they then leave the notify lists too).
      const { members, unseen } = await saveGroupMembers(tx, g.id, memberIds, removedKept(formData));
      // Only members can be picked to hear of the group's requests.
      const notify = (key: "notifyNewIds" | "notifyUpdatedIds" | "notifyUnpickedIds") =>
        keepUndrawn(before?.[key] ?? [], data[key], (userId) => !unseen.includes(userId)).filter((userId) => members.includes(userId));
      return tx.technicianGroup.update({ where: { id: g.id }, data: { notifyNewIds: notify("notifyNewIds"), notifyUpdatedIds: notify("notifyUpdatedIds"), notifyUnpickedIds: notify("notifyUnpickedIds") } });
    });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "TechnicianGroup", entityId: group.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/technician-groups");
  redirect("/admin/technician-groups");
}

export async function deleteTechnicianGroup(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  try {
    await db.technicianGroup.delete({ where: { id } });
  } catch (err) {
    return dbErrorToState(err);
  }
  await audit({ actorId: admin.id, action: "delete", entityType: "TechnicianGroup", entityId: id });
  revalidatePath("/admin/technician-groups");
  redirect("/admin/technician-groups");
}
