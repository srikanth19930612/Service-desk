"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { MAX_PANEL_PROPERTIES, requestLayoutFromForm, tickedPanelProperties } from "@/lib/request-layout";
import { panelCustomFields, saveMyRequestLayout } from "@/lib/request-layout-store";

export async function saveMyRequestLayoutAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") return { error: "Only technicians arrange this page." };
  if (tickedPanelProperties(formData.keys()) > MAX_PANEL_PROPERTIES) return { error: `Pick at most ${MAX_PANEL_PROPERTIES} properties.` };
  try {
    await saveMyRequestLayout(user.id, requestLayoutFromForm((name) => (formData.get(name) as string | null) ?? null, (await panelCustomFields()).map((f) => f.key)));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save." };
  }
  revalidatePath("/requests", "layout");
  return { ok: true, message: "Your layout is saved." };
}

export async function resetMyRequestLayoutAction(): Promise<FormState> {
  const user = await requireUser();
  await saveMyRequestLayout(user.id, null);
  revalidatePath("/requests", "layout");
  return { ok: true };
}
