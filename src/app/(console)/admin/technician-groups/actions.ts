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
});

export async function saveTechnicianGroup(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const parsed = parseForm(GroupSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { memberIds, ...data } = parsed.data;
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
