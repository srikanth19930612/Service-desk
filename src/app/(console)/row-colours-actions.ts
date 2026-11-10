"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { LIST_COLUMN_SETS } from "@/lib/list-columns";
import { isRowColourList, readRowColourForm } from "@/lib/row-colours";
import { saveRowColours } from "@/lib/row-colours-store";
import { colourValuesFor } from "@/lib/row-colours-values";

/**
 * Saves the person's own row colours on a list from the editor, and turns them on; Reset puts
 * the list back to no colours. Only what they see changes, so anyone who can open the list may.
 */
export async function saveRowColoursAction(list: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!isRowColourList(list)) return { error: "That list has no row colours." };
  if (formData.get("op") === "reset") {
    await saveRowColours(user.id, list, null);
    revalidatePath(LIST_COLUMN_SETS[list].path);
    return { ok: true, message: "Row colours reset." };
  }
  const values = await colourValuesFor(list);
  const read = readRowColourForm(
    list,
    {
      by: formData.get("by"),
      values: formData.getAll("ruleValue"),
      colours: formData.getAll("ruleColour"),
      fallback: formData.get("fallbackOn") === "on" ? formData.get("fallback") : "",
      columns: formData.getAll("column"),
      opacity: formData.get("opacity"),
    },
    (field) => new Set((values[field] ?? []).map((v) => v.id)),
  );
  if (!read.ok) return { error: "Check the row colours.", fieldErrors: read.fieldErrors };
  await saveRowColours(user.id, list, (current) => ({ ...current, ...read.value, list: true }));
  revalidatePath(LIST_COLUMN_SETS[list].path);
  return { ok: true, message: "Row colours saved." };
}

/** The menu's two switches: row colours in the list, and in the Template View too. */
export async function setRowColoursOnAction(list: string, which: "list" | "template", on: boolean): Promise<FormState> {
  const user = await requireUser();
  if (!isRowColourList(list)) return { error: "That list has no row colours." };
  await saveRowColours(user.id, list, (current) =>
    which === "list" ? { ...current, list: on, template: on ? current.template : false } : { ...current, template: on && current.list },
  );
  revalidatePath(LIST_COLUMN_SETS[list].path);
  return { ok: true };
}
