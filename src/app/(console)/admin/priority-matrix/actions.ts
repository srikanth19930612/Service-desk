"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";

export async function savePriorityMatrix(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const cells: { impactId: string; urgencyId: string; priorityId: string }[] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("cell:") || typeof value !== "string" || !value) continue;
    const [, impactId, urgencyId] = key.split(":");
    cells.push({ impactId, urgencyId, priorityId: value });
  }
  await db.$transaction(async (tx) => {
    await tx.priorityMatrix.deleteMany();
    await tx.priorityMatrix.createMany({ data: cells });
  });
  await audit({ actorId: admin.id, action: "update", entityType: "PriorityMatrix", changes: { cells: cells.length } });
  revalidatePath("/admin/priority-matrix");
  return { ok: true, message: "Priority matrix saved." };
}
