"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { isColumnList, LIST_COLUMN_SETS } from "@/lib/list-columns";
import { saveListColumns } from "@/lib/list-columns-store";
import { fieldColumns } from "@/lib/list-fields";
import { listFieldDefs } from "@/lib/list-fields-store";

/** Saves the person's own columns for a list, or puts them back to the list's defaults. */
export async function saveListColumnsAction(list: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!isColumnList(list)) return { error: "That list has no column chooser." };
  const reset = formData.get("op") === "reset";
  // Phase 215: the list's active additional fields can be picked too (Phase 217: on a project's Tasks tab as well).
  await saveListColumns(user.id, list, reset ? null : formData.getAll("column").map(String), fieldColumns(await listFieldDefs(list)));
  // A list inside a record page (a project's tasks) names its route pattern, which needs the type.
  const path = LIST_COLUMN_SETS[list].path;
  if (path.includes("[")) revalidatePath(path, "page");
  else revalidatePath(path);
  return { ok: true };
}
