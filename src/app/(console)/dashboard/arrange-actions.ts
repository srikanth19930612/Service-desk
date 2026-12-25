"use server";

// Phase 368: saving the layout arranged on the dashboard itself.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { DASHBOARDS, isDashboardKey, layoutFromJson, withLayout, withNewWidgets, type DashboardKey } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";

const ID = /^[A-Za-z0-9_-]{1,40}$/;

/** The dashboard's address with its site and group kept (the group only where the dashboard has one). */
function homeOf(dashboard: DashboardKey, formData: FormData, extra: Record<string, string> = {}) {
  const site = String(formData.get("site") ?? "");
  const group = String(formData.get("group") ?? "");
  const q = new URLSearchParams({
    ...(dashboard === "helpdesk" ? {} : { dashboard }),
    ...(ID.test(site) ? { site } : {}),
    ...(DASHBOARDS[dashboard].group && ID.test(group) ? { group } : {}),
    ...extra,
  }).toString();
  return q ? `/dashboard?${q}` : "/dashboard";
}

/**
 * Stores the arranged layout of one dashboard (JSON in `layout`), keeping the person's layouts of
 * the others. Unknown and repeated widgets are dropped; a layout left with none is not stored.
 */
export async function arrangeDashboardAction(formData: FormData) {
  const user = await requireUser();
  const raw = formData.get("dashboard");
  // Phase 374: only built-in dashboards keep a layout here; a custom one is changed on its own page.
  if (raw !== null && raw !== "" && !isDashboardKey(raw)) redirect("/dashboard");
  const dashboard: DashboardKey = isDashboardKey(raw) ? raw : "helpdesk";
  const layout = layoutFromJson(String(formData.get("layout") ?? ""), dashboard);
  if (!layout) redirect(homeOf(dashboard, formData, { arrange: "1", error: "empty" }));
  const row = await db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } });
  await db.user.update({ where: { id: user.id }, data: { dashboardLayout: withLayout(row?.dashboardLayout, dashboard, layout) } });
  revalidatePath("/dashboard");
  redirect(homeOf(dashboard, formData));
}

/**
 * Phase 425: the answer to "new widgets are available" on a dashboard the person arranged
 * themself: `add` puts them at the end of their layout, anything else leaves them out. Either way
 * the notice does not come back for these widgets.
 */
export async function newWidgetsAction(formData: FormData) {
  const user = await requireUser();
  const raw = formData.get("dashboard");
  const dashboard: DashboardKey = isDashboardKey(raw) ? raw : "helpdesk";
  const row = await db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } });
  const next = withNewWidgets(row?.dashboardLayout, dashboard, formData.get("answer") === "add");
  if (next) await db.user.update({ where: { id: user.id }, data: { dashboardLayout: next } });
  revalidatePath("/dashboard");
  redirect(homeOf(dashboard, formData));
}
