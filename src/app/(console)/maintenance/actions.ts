"use server";

import { appTimeZone } from "@/lib/time";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { generateNow, MAINTENANCE_REQUEST_FIELDS, MaintenanceError, saveSchedule, type MaintenanceInput } from "@/lib/maintenance/service";

export async function saveMaintenanceAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "maintenance", "edit")) return { error: "You cannot change maintenance schedules." };
  const raw = formToObject(formData);
  const s = (k: string) => (String(raw[k] ?? "").trim() === "" ? null : String(raw[k]).trim());
  const zone = s("timeZone") ?? appTimeZone();
  // Dates in the form are wall-clock times in the schedule's own zone.
  const local = (v: string | null, endOfDay = false) => {
    if (!v) return null;
    const d = DateTime.fromISO(v, { zone });
    return d.isValid ? (endOfDay ? d.endOf("day") : d).toJSDate() : null;
  };
  let saved;
  try {
    saved = await saveSchedule(
      id,
      {
        name: s("name") ?? "",
        kind: (s("kind") ?? "REQUEST") as MaintenanceInput["kind"],
        subject: s("subject") ?? "",
        description: s("description"),
        requesterId: s("requesterId") ?? "",
        templateId: s("templateId"),
        groupId: s("groupId"),
        technicianId: s("technicianId"),
        priorityId: s("priorityId"),
        changeTypeId: s("changeTypeId"),
        startsAt: local(s("startsAt")) as Date,
        recurrence: (s("recurrence") ?? "WEEKLY") as MaintenanceInput["recurrence"],
        interval: s("interval") ?? 1,
        weekdays: formData.getAll("weekdays").map(Number),
        until: local(s("until"), true),
        timeZone: zone,
        isActive: raw.isActive === "on",
        requestFields: Object.fromEntries(MAINTENANCE_REQUEST_FIELDS.flatMap(([key]) => (s(`rf_${key}`) ? [[key, s(`rf_${key}`)]] : []))),
        emailsToNotify: (s("emailsToNotify") ?? "")
          .split(/[,;\s]+/)
          .map((e) => e.trim())
          .filter(Boolean),
      },
      user.id,
    );
  } catch (err) {
    if (err instanceof MaintenanceError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/maintenance");
  redirect(`/maintenance/${saved.id}`);
}

export async function deleteMaintenanceAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "maintenance", "edit")) return { error: "You cannot change maintenance schedules." };
  await db.maintenanceSchedule.delete({ where: { id } });
  await db.auditLog.create({ data: { actorId: user.id, action: "maintenance.deleted", entityType: "MaintenanceSchedule", entityId: id } });
  revalidatePath("/maintenance");
  redirect("/maintenance");
}

export async function generateNowAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "maintenance", "edit")) return { error: "You cannot change maintenance schedules." };
  let what: string;
  try {
    what = await generateNow(id, user.id);
  } catch (err) {
    if (err instanceof MaintenanceError) return { error: err.message };
    throw err;
  }
  revalidatePath("/maintenance");
  revalidatePath(`/maintenance/${id}`);
  return { ok: true, message: `Raised ${what}.` };
}
