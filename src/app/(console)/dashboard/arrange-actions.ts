"use server";

// Phase 368: saving the layout arranged on the dashboard itself.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { DASHBOARDS, isDashboardKey, layoutFromJson, withLayout, type DashboardKey } from "@/lib/dashboard-layout";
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
  return q ? `/?${q}` : "/";
}

/**
 * Stores the arranged layout of one dashboard (JSON in `layout`), keeping the person's layouts of
 * the others. Unknown and repeated widgets are dropped; a layout left with none is not stored.
 */
export async function arrangeDashboardAction(formData: FormData) {
  const user = await requireUser();
  const raw = formData.get("dashboard");
  // Phase 374: only built-in dashboards keep a layout here; a custom one is changed on its own page.
  if (raw !== null && raw !== "" && !isDashboardKey(raw)) redirect("/");
  const dashboard: DashboardKey = isDashboardKey(raw) ? raw : "helpdesk";
  const layout = layoutFromJson(String(formData.get("layout") ?? ""), dashboard);
  if (!layout) redirect(homeOf(dashboard, formData, { arrange: "1", error: "empty" }));
  const row = await db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } });
  await db.user.update({ where: { id: user.id }, data: { dashboardLayout: withLayout(row?.dashboardLayout, dashboard, layout) } });
  revalidatePath("/");
  redirect(homeOf(dashboard, formData));
}
