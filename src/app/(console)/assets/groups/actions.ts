"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CRITERIA_KEYS, deleteGroup, GroupError, removeFromGroup, saveGroup } from "@/lib/assets/groups";
import type { AssetActor } from "@/lib/assets/service";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";

const actorOf = (u: CurrentUser): AssetActor => ({ id: u.id, name: u.name, type: "user" });

const fail = (err: unknown): FormState => {
  if (err instanceof GroupError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
};

export async function saveGroupAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "assets", "edit")) return { error: "You cannot manage asset groups." };
  let savedId: string;
  try {
    const criteria = Object.fromEntries(CRITERIA_KEYS.flatMap((k) => (formData.get(`c_${k}`) ? [[k, String(formData.get(`c_${k}`))]] : [])));
    savedId = (
      await saveGroup(
        id,
        { name: String(formData.get("name") ?? ""), description: String(formData.get("description") ?? "") || null, kind: formData.get("kind") === "DYNAMIC" ? "DYNAMIC" : "STATIC", criteria },
        actorOf(user),
      )
    ).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/assets/groups");
  revalidatePath("/assets");
  if (!id) redirect(`/assets/groups/${savedId}`);
  return { ok: true, message: "Saved." };
}

export async function deleteGroupAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "assets", "edit")) return { error: "You cannot manage asset groups." };
  await deleteGroup(id, actorOf(user));
  revalidatePath("/assets");
  redirect("/assets/groups");
}

export async function removeMemberAction(groupId: string, assetId: string): Promise<FormState> {
  const user = await requireUser();
  try {
    await removeFromGroup(user, groupId, assetId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/assets/groups/${groupId}`);
  revalidatePath("/assets");
  return { ok: true, message: "Removed from the group." };
}
