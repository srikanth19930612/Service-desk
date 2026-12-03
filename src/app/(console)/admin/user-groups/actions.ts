"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { removedKept, saveUserGroupMembers } from "@/lib/group-members";
import { dbErrorToState, parseForm, zIdList, zOptionalText, zText, type FormState } from "@/lib/form";

const GroupSchema = z.object({ name: zText(), description: zOptionalText(), memberIds: zIdList });

export async function saveUserGroup(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  const parsed = parseForm(GroupSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { memberIds, ...data } = parsed.data;
  try {
    const group = await db.$transaction(async (tx) => {
      const g = id ? await tx.userGroup.update({ where: { id }, data }) : await tx.userGroup.create({ data });
      // Phase 283: members the form did not list (people switched off since) stay, unless (Phase 310)
      // the person ticked Remove beside them.
      await saveUserGroupMembers(tx, g.id, memberIds, removedKept(formData));
      return g;
    });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "UserGroup", entityId: group.id, changes: parsed.data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/user-groups");
  redirect("/admin/user-groups");
}

export async function deleteUserGroup(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.users");
  await db.userGroup.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "UserGroup", entityId: id });
  revalidatePath("/admin/user-groups");
  redirect("/admin/user-groups");
}
