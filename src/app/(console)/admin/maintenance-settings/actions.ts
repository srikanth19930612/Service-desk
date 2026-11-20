"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import type { MaintenanceKind } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { type FormState } from "@/lib/form";
import { maintenanceNumbering, setNextMaintenanceNumber } from "@/lib/maintenance/numbering";
import { nextNumberError } from "@/lib/requests/request-numbering";
import { saveSetting, SETTINGS } from "@/lib/settings";

const KINDS = [
  { kind: "REQUEST", next: "requestNext" },
  { kind: "CHANGE", next: "changeNext" },
  { kind: "TASK", next: "taskNext" },
] as const satisfies readonly { kind: MaintenanceKind; next: string }[];

/** Phase 255: each kind's ID prefix and next number; numbers only move forward. */
export async function saveMaintenanceIds(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.helpdesk");
  const text = (k: string) => String(formData.get(k) ?? "");
  const prefixes = SETTINGS.maintenance.safeParse({ requestPrefix: text("requestPrefix"), changePrefix: text("changePrefix"), taskPrefix: text("taskPrefix") });
  const fieldErrors: Record<string, string[]> = prefixes.success ? {} : (z.flattenError(prefixes.error).fieldErrors as Record<string, string[]>);
  // Every number is checked before anything is saved; one already next is left alone.
  const now = await maintenanceNumbering();
  const moves: { kind: MaintenanceKind; raw: string }[] = [];
  for (const k of KINDS) {
    const raw = text(k.next).trim();
    if (raw === String(now[k.kind].next)) continue;
    const error = nextNumberError(raw, now[k.kind].next, now[k.kind].highestUsed);
    if (error) fieldErrors[k.next] = [error];
    else moves.push({ kind: k.kind, raw });
  }
  if (!prefixes.success || Object.keys(fieldErrors).length) return { error: "Check the highlighted fields.", fieldErrors };
  await saveSetting("maintenance", prefixes.data);
  const moved: Record<string, number> = {};
  for (const m of moves) {
    const result = await setNextMaintenanceNumber(m.kind, m.raw);
    // Someone raised a schedule meanwhile: say so on that field; the rest is saved.
    if ("error" in result) fieldErrors[KINDS.find((k) => k.kind === m.kind)!.next] = [result.error];
    else moved[m.kind] = result.next;
  }
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.maintenance", changes: { ...prefixes.data, next: moved } });
  revalidatePath("/admin/maintenance-settings");
  revalidatePath("/maintenance");
  if (Object.keys(fieldErrors).length) return { error: "Saved, except the highlighted number.", fieldErrors };
  return { ok: true, message: "Maintenance ID settings saved." };
}
