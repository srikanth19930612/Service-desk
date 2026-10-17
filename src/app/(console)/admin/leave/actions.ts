"use server";

import { appTimeZone } from "@/lib/time";
import { revalidatePath } from "next/cache";
import { DateTime } from "luxon";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, zOptionalText, type FormState } from "@/lib/form";

// datetime-local values carry no zone: read them in the service desk's zone.
const ZONE = appTimeZone();
const localDate = z
  .string()
  .min(1, { error: "Required." })
  .transform((v, ctx) => {
    const d = DateTime.fromISO(v, { zone: ZONE });
    if (!d.isValid) {
      ctx.addIssue({ code: "custom", message: "Pick a date and time." });
      return z.NEVER;
    }
    return d.toJSDate();
  });

const LeaveSchema = z
  .object({ userId: z.string().min(1, { error: "Choose a technician." }), startsAt: localDate, endsAt: localDate, reason: zOptionalText(200) })
  .refine((v) => v.endsAt > v.startsAt, { path: ["endsAt"], error: "Must be after the start." });

export async function addLeave(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const parsed = parseForm(LeaveSchema, formData);
  if (!parsed.ok) return parsed.state;
  const row = await db.technicianUnavailability.create({ data: parsed.data });
  await audit({ actorId: admin.id, action: "create", entityType: "TechnicianUnavailability", entityId: row.id, changes: parsed.data });
  revalidatePath("/admin/leave");
  return { ok: true, message: "Leave added." };
}

export async function deleteLeave(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  await db.technicianUnavailability.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "TechnicianUnavailability", entityId: id });
  revalidatePath("/admin/leave");
  return undefined;
}
