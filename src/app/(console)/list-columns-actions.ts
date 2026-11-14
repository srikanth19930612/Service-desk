"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { isColumnList, LIST_COLUMN_SETS } from "@/lib/list-columns";
import { saveListColumns } from "@/lib/list-columns-store";

/** Saves the person's own columns for a list, or puts them back to the list's defaults. */
export async function saveListColumnsAction(list: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!isColumnList(list)) return { error: "That list has no column chooser." };
  const reset = formData.get("op") === "reset";
  await saveListColumns(user.id, list, reset ? null : formData.getAll("column").map(String));
  // A list inside a record page (a project's tasks) names its route pattern, which needs the type.
  const path = LIST_COLUMN_SETS[list].path;
  if (path.includes("[")) revalidatePath(path, "page");
  else revalidatePath(path);
  return { ok: true };
}
