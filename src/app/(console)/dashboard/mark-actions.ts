"use server";
// Phase 379: star or pin a dashboard (or take the star or pin off), from the dashboard page.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { canMarkDashboard } from "@/lib/dashboards/marks-access";
import { backTo, isDashboardRef, isMark, marksOf, toggleMark } from "@/lib/dashboards/marks";

export async function markDashboardAction(formData: FormData) {
  const user = await requireUser();
  const mark = formData.get("mark");
  const ref = formData.get("ref");
  const back = backTo(formData.get("back"));
  // Only a dashboard the person may see can be marked; anything else changes nothing.
  if (!isMark(mark) || !isDashboardRef(ref) || !(await canMarkDashboard(user, ref))) redirect(back);
  const row = await db.user.findUnique({ where: { id: user.id }, select: { dashboardMarks: true } });
  const { marks, full } = toggleMark(marksOf(row?.dashboardMarks), mark, ref);
  if (full) redirect(`${back}${back.includes("?") ? "&" : "?"}full=${mark}`);
  await db.user.update({ where: { id: user.id }, data: { dashboardMarks: marks } });
  // Every dashboard address shows the marks (the switcher and the pinned links), so none of the copies
  // the browser keeps may be shown again unchanged.
  revalidatePath("/dashboard");
  redirect(back);
}
