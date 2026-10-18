"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { requireUser } from "@/lib/auth/session";
import { layoutFromForm } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";

export async function saveDashboardAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const layout = layoutFromForm((name) => (formData.has(name) ? String(formData.get(name)) : null));
  if (!layout.length) return { error: "Choose at least one widget." };
  await db.user.update({ where: { id: user.id }, data: { dashboardLayout: layout } });
  revalidatePath("/");
  redirect("/");
}

export async function resetDashboardAction(): Promise<FormState> {
  const user = await requireUser();
  await db.user.update({ where: { id: user.id }, data: { dashboardLayout: Prisma.DbNull } });
  revalidatePath("/");
  redirect("/");
}
