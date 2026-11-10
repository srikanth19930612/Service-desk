"use server";

import { appTimeZone } from "@/lib/time";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { createSchedule, ScheduleError } from "@/lib/reports/schedules";

const TimingSchema = z
  .object({
    frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]),
    day: z.coerce.number().int().min(1).max(28),
    hour: z.coerce.number().int().min(0, { error: "0 to 23." }).max(23, { error: "0 to 23." }),
  })
  .refine((t) => t.frequency !== "WEEKLY" || t.day <= 7, { path: ["day"], error: "For weekly, use 1 (Monday) to 7 (Sunday)." });

/** Only the report's owner schedules it. */
export async function addScheduleAction(reportId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const report = await db.report.findUnique({ where: { id: reportId }, select: { ownerId: true } });
  if (!report || report.ownerId !== user.id) return { error: "Only the owner can schedule this report." };
  const t = TimingSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!t.success) return { fieldErrors: z.flattenError(t.error).fieldErrors as Record<string, string[]> };
  const recipients = formData.getAll("recipientIds").map(String).filter(Boolean);
  if (!recipients.length) return { fieldErrors: { recipientIds: ["Choose at least one person."] } };
  const site = await db.site.findFirst({ orderBy: { createdAt: "asc" }, select: { timeZone: true } });
  try {
    const s = await createSchedule(reportId, { ...t.data, timeZone: site?.timeZone ?? appTimeZone() }, recipients, user.id);
    await audit({ actorId: user.id, action: "create", entityType: "ReportSchedule", entityId: s.id, changes: { reportId, ...t.data, recipients: recipients.length } });
  } catch (err) {
    if (err instanceof ScheduleError) return { error: err.message };
    throw err;
  }
  revalidatePath(`/reports/${reportId}`);
  return { ok: true, message: "Scheduled." };
}

export async function deleteScheduleAction(reportId: string, scheduleId: string): Promise<FormState> {
  const user = await requireUser();
  const s = await db.reportSchedule.findUnique({ where: { id: scheduleId }, include: { report: { select: { ownerId: true } } } });
  if (!s || s.reportId !== reportId || s.report.ownerId !== user.id) return { error: "Only the owner can change this schedule." };
  await db.reportSchedule.delete({ where: { id: scheduleId } });
  await audit({ actorId: user.id, action: "delete", entityType: "ReportSchedule", entityId: scheduleId });
  revalidatePath(`/reports/${reportId}`);
}
