"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { saveLevelChange, type LevelChange } from "@/lib/survey-levels";

async function apply(change: LevelChange): Promise<FormState> {
  const admin = await requireAdmin("admin.portal");
  const out = await saveLevelChange(change, admin.id);
  if ("error" in out) return { error: out.error, fieldErrors: { name: [out.error] } };
  revalidatePath("/admin/survey-levels");
  return { ok: true };
}

export async function addLevelAction(_: FormState, formData: FormData) {
  return apply({ op: "add", name: String(formData.get("name") ?? "") });
}

export async function renameLevelAction(index: number, _: FormState, formData: FormData) {
  return apply({ op: "rename", index, name: String(formData.get("name") ?? "") });
}

/** The up and down arrows (plain forms, so nothing to report back). */
export async function moveLevelAction(index: number, by: -1 | 1): Promise<void> {
  await apply({ op: "move", index, by });
}

export async function deleteLevelAction(index: number) {
  return apply({ op: "delete", index });
}
