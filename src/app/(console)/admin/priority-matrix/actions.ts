"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { postedCells, savePriorityCells } from "@/lib/priority-matrix";

export async function savePriorityMatrix(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  // Phase 280: only the cells the page posted change; those of an impact or urgency switched off stay.
  const cells = postedCells(formData.entries());
  const saved = await db.$transaction((tx) => savePriorityCells(tx, cells));
  await audit({ actorId: admin.id, action: "update", entityType: "PriorityMatrix", changes: { cells: saved.set, cleared: saved.cleared } });
  revalidatePath("/admin/priority-matrix");
  return { ok: true, message: "Priority matrix saved." };
}
