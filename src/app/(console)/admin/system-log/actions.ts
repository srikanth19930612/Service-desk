"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { parseSystemLogParams, systemLogWhere } from "@/lib/system-log";

/** Deletes the ticked entries. */
export async function deleteSystemLogsAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const ids = formData.getAll("id").map(String).filter(Boolean).slice(0, 500);
  if (!ids.length) return { error: "Tick the entries to delete." };
  const done = await db.systemLog.deleteMany({ where: { id: { in: ids } } });
  await audit({ actorId: admin.id, action: "delete", entityType: "SystemLog", changes: { deleted: done.count } });
  revalidatePath("/admin/system-log");
  return { ok: true, message: `${done.count} deleted.` };
}

/** "Delete all": every entry the current filters show. */
export async function deleteAllSystemLogsAction(query: string): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const p = parseSystemLogParams(Object.fromEntries(new URLSearchParams(query)));
  const done = await db.systemLog.deleteMany({ where: systemLogWhere(p) });
  await audit({ actorId: admin.id, action: "delete", entityType: "SystemLog", changes: { deleted: done.count, filters: query || "none" } });
  revalidatePath("/admin/system-log");
  return { ok: true, message: `${done.count} deleted.` };
}
