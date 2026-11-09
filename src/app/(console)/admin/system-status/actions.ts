"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { watchSystem } from "@/lib/monitoring/alerts";

/** "Check now": one round of the system watch, as the worker runs every 5 minutes. */
export async function checkNowAction(): Promise<FormState> {
  await requireAdmin("admin.data");
  const { raised, cleared } = await watchSystem();
  revalidatePath("/admin/system-status");
  const told = [raised ? `${raised} new ${raised === 1 ? "problem" : "problems"} announced` : "", cleared ? `${cleared} resolved` : ""].filter(Boolean);
  return { ok: true, message: told.length ? `Checked: ${told.join(", ")}.` : "Checked." };
}
