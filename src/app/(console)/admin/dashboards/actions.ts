"use server";

// Phase 369: Setup > Dashboards, the standard layouts set for everyone, a role or a technician group.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { DASHBOARDS_ADMIN_AREA, deleteDefault, moveDefault, parseTarget, saveDefault } from "@/lib/dashboard-defaults";
import { isDashboardKey, layoutFromJson, type DashboardKey } from "@/lib/dashboard-layout";

const listOf = (dashboard: DashboardKey, extra = "") => `/admin/dashboards?dashboard=${dashboard}${extra}`;

/** Stores the layout arranged in the editor for the audience in `target`. */
export async function saveDefaultAction(formData: FormData) {
  const admin = await requireAdmin(DASHBOARDS_ADMIN_AREA);
  const raw = formData.get("dashboard");
  const dashboard: DashboardKey = isDashboardKey(raw) ? raw : "helpdesk";
  const target = String(formData.get("target") ?? "");
  const audience = parseTarget(target);
  if (!audience) redirect(listOf(dashboard));
  const layout = layoutFromJson(String(formData.get("layout") ?? ""), dashboard);
  if (!layout) redirect(`/admin/dashboards/edit?${new URLSearchParams({ dashboard, target, error: "empty" })}`);
  const result = await saveDefault(admin, dashboard, audience, layout);
  if ("error" in result) redirect(listOf(dashboard, "&error=gone"));
  revalidatePath("/dashboard");
  redirect(listOf(dashboard, "&saved=1"));
}

export async function deleteDefaultAction(dashboard: DashboardKey, id: string) {
  const admin = await requireAdmin(DASHBOARDS_ADMIN_AREA);
  await deleteDefault(admin, id);
  revalidatePath("/dashboard");
  redirect(listOf(dashboard));
}

export async function moveDefaultAction(formData: FormData) {
  const admin = await requireAdmin(DASHBOARDS_ADMIN_AREA);
  const raw = formData.get("dashboard");
  const dashboard: DashboardKey = isDashboardKey(raw) ? raw : "helpdesk";
  const direction = formData.get("direction") === "up" ? "up" : "down";
  await moveDefault(admin, String(formData.get("id") ?? ""), direction);
  revalidatePath("/dashboard");
  redirect(listOf(dashboard));
}
