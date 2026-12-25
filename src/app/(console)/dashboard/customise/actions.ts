"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { requireUser } from "@/lib/auth/session";
import { isDashboardKey, layoutFromForm, withLayout, type DashboardKey } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";

const homeOf = (dashboard: DashboardKey) => (dashboard === "helpdesk" ? "/dashboard" : `/dashboard?dashboard=${dashboard}`);

/** Saves one dashboard's layout; the person's layouts of the other dashboards are kept (Phase 367). */
export async function saveDashboardAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = formData.get("dashboard");
  // Phase 374: a custom dashboard is changed on its own page, never here.
  if (raw !== null && raw !== "" && !isDashboardKey(raw)) return { error: "This dashboard is changed on its own page." };
  const dashboard: DashboardKey = isDashboardKey(raw) ? raw : "helpdesk";
  const layout = layoutFromForm((name) => (formData.has(name) ? String(formData.get(name)) : null), dashboard);
  if (!layout.length) return { error: "Choose at least one widget." };
  const row = await db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } });
  await db.user.update({ where: { id: user.id }, data: { dashboardLayout: withLayout(row?.dashboardLayout, dashboard, layout) } });
  revalidatePath("/dashboard");
  redirect(homeOf(dashboard));
}

/** Back to the standard layout of one dashboard only. */
export async function resetDashboardAction(raw: string): Promise<FormState> {
  const user = await requireUser();
  const dashboard: DashboardKey = isDashboardKey(raw) ? raw : "helpdesk";
  const row = await db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } });
  const rest = withLayout(row?.dashboardLayout, dashboard, null);
  await db.user.update({ where: { id: user.id }, data: { dashboardLayout: Object.keys(rest).length ? rest : Prisma.DbNull } });
  revalidatePath("/dashboard");
  redirect(homeOf(dashboard));
}
