"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { LIST_COLUMN_SETS } from "@/lib/list-columns";
import { DENSITIES, isDensityList, isListDensity, type DensityList } from "@/lib/list-density";
import { isRefreshList, refreshLabel, refreshMinutes } from "@/lib/list-refresh";
import { saveListDensity, saveListRefresh } from "@/lib/list-refresh-store";

/** A list's page, to show the new choice. A list inside a record page (a project's tasks) names its route pattern, which needs the type. */
function revalidateList(list: DensityList) {
  // Phase 412: the lists of people have no column choice; requesters also have a tab of their own.
  if (list === "requesters" || list === "technicians") {
    revalidatePath("/admin/users");
    if (list === "requesters") revalidatePath("/requesters");
    return;
  }
  // The request list keeps its own columns (Phase 213 added its Table settings), the others are column lists.
  const path = list === "requests" ? "/requests" : LIST_COLUMN_SETS[list].path;
  if (path.includes("[")) revalidatePath(path, "page");
  else revalidatePath(path);
}

/** Phase 214: saves the person's row spacing for a list (Table settings' Display density). */
export async function saveListDensityAction(list: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!isDensityList(list)) return { error: "That list has no display density." };
  const density = formData.get("density");
  if (!isListDensity(density)) return { error: "Choose Compact or Comfort." };
  await saveListDensity(user.id, list, density);
  revalidateList(list);
  return { ok: true, message: `${DENSITIES[density]} rows.` };
}

/** Phase 193: saves how often the person's list reloads itself (Table settings' Refresh frequency). */
export async function saveListRefreshAction(list: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!isRefreshList(list)) return { error: "That list has no refresh frequency." };
  const minutes = refreshMinutes(formData.get("refresh"));
  if (minutes === null) return { error: "Choose how often the list refreshes." };
  await saveListRefresh(user.id, list, minutes);
  revalidateList(list);
  return { ok: true, message: minutes ? `Refreshes every ${refreshLabel(minutes)}.` : "Refresh turned off." };
}
