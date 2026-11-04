"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { MAX_PANEL_PROPERTIES, requestLayoutFromForm, tickedPanelProperties } from "@/lib/request-layout";
import { panelCustomFields, saveOrgRequestLayout } from "@/lib/request-layout-store";
import { getSetting, saveSetting } from "@/lib/settings";
import { audit } from "@/lib/audit";
import { MAX_PORTAL_PROPERTIES, portalRequestPageFromForm, portalRequestPageToSave } from "@/lib/portal-request-page";

export async function saveOrgRequestLayoutAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  if (tickedPanelProperties(formData.keys()) > MAX_PANEL_PROPERTIES) return { error: `Pick at most ${MAX_PANEL_PROPERTIES} properties.` };
  const layout = requestLayoutFromForm((name) => (formData.get(name) as string | null) ?? null, (await panelCustomFields()).map((f) => f.key));
  await saveOrgRequestLayout(layout, formData.get("allowPersonal") === "on", admin.id);
  revalidatePath("/admin/request-layout");
  revalidatePath("/requests", "layout");
  return { ok: true, message: "Layout saved." };
}

/** Back to the standard page; the personal-layout switch stays as it is. */
export async function resetOrgRequestLayoutAction(): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  await saveOrgRequestLayout(null, (await getSetting("requestLayout")).allowPersonal, admin.id);
  revalidatePath("/admin/request-layout");
  revalidatePath("/requests", "layout");
  return { ok: true };
}

/** The requester layout: the portal's request page (a setting of its own). */
export async function savePortalRequestPageAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const get = (name: string) => (formData.get(name) as string | null) ?? null;
  const ticked = [...formData.keys()].filter((k) => k.startsWith("pshow_")).length;
  if (ticked > MAX_PORTAL_PROPERTIES) return { error: `Pick at most ${MAX_PORTAL_PROPERTIES} properties.` };
  const layout = portalRequestPageToSave(portalRequestPageFromForm(get, (await panelCustomFields(true)).map((f) => f.key)));
  await saveSetting("portalRequestPage", { layout });
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.portalRequestPage", changes: { layout } });
  revalidatePath("/admin/request-layout");
  revalidatePath("/portal", "layout");
  return { ok: true, message: "Requester layout saved." };
}

export async function resetPortalRequestPageAction(): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  await saveSetting("portalRequestPage", { layout: null });
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.portalRequestPage", changes: { layout: null } });
  revalidatePath("/admin/request-layout");
  revalidatePath("/portal", "layout");
  return { ok: true };
}
