"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { LIST_COLUMN_SETS } from "@/lib/list-columns";
import { isRefreshList, refreshLabel, refreshMinutes } from "@/lib/list-refresh";
import { saveListRefresh } from "@/lib/list-refresh-store";

/** Phase 193: saves how often the person's list reloads itself (Table settings' Refresh frequency). */
export async function saveListRefreshAction(list: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!isRefreshList(list)) return { error: "That list has no refresh frequency." };
  const minutes = refreshMinutes(formData.get("refresh"));
  if (minutes === null) return { error: "Choose how often the list refreshes." };
  await saveListRefresh(user.id, list, minutes);
  // A list inside a record page (a project's tasks) names its route pattern, which needs the type.
  // The request list keeps its own columns (Phase 213 added its refresh), the others are column lists.
  const path = list === "requests" ? "/requests" : LIST_COLUMN_SETS[list].path;
  if (path.includes("[")) revalidatePath(path, "page");
  else revalidatePath(path);
  return { ok: true, message: minutes ? `Refreshes every ${refreshLabel(minutes)}.` : "Refresh turned off." };
}
