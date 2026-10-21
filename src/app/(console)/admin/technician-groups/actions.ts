"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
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
  // Only members can be picked to hear of the group's requests.
  const members = (ids: string[]) => ids.filter((id) => memberIds.includes(id));
  const unpickedAfterMinutes = unpickedDays * 1440 + unpickedHours * 60 + unpickedMinutes;
  if (rest.notifyUnpicked && unpickedAfterMinutes < 1) return { fieldErrors: { unpickedMinutes: ["Say how long a request may wait unpicked."] } };
  const data = {
    ...rest,
    notifyNewIds: members(rest.notifyNewIds),
    notifyUpdatedIds: members(rest.notifyUpdatedIds),
    notifyUnpickedIds: members(rest.notifyUnpickedIds),
    unpickedAfterMinutes: Math.max(1, unpickedAfterMinutes),
  };
  try {
    const group = await db.$transaction(async (tx) => {
      const g = id ? await tx.technicianGroup.update({ where: { id }, data }) : await tx.technicianGroup.create({ data });
      await tx.technicianGroupMember.deleteMany({ where: { groupId: g.id } });
      await tx.technicianGroupMember.createMany({ data: memberIds.map((userId) => ({ groupId: g.id, userId })) });
      return g;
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
