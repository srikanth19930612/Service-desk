"use server";

import { appTimeZone } from "@/lib/time";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { deleteSchedule, generateNow, MAINTENANCE_REQUEST_FIELDS, MaintenanceError, saveSchedule, setScheduleActive, type MaintenanceInput } from "@/lib/maintenance/service";
import { assetWhereFor } from "@/lib/assets/scope";
import { removeFiles, saveFiles, validateFiles } from "@/lib/storage";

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
  // Assets: those the person may see, plus any the schedule already had.
  const pickedAssets = [...new Set(formData.getAll("assetIds").map(String).filter(Boolean))];
  const had = id ? ((await db.maintenanceSchedule.findUnique({ where: { id }, select: { assetIds: true } }))?.assetIds ?? []) : [];
  const assetScope = assetWhereFor(user, "view");
  const visible = pickedAssets.length && assetScope ? (await db.asset.findMany({ where: { AND: [assetScope, { id: { in: pickedAssets } }] }, select: { id: true } })).map((a) => a.id) : [];
  const assetIds = pickedAssets.filter((a) => visible.includes(a) || had.includes(a));
  if (assetIds.length !== pickedAssets.length) return { fieldErrors: { assetIds: ["Pick assets you can see."] } };
  const uploads = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const fileError = validateFiles(uploads);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  const stored = uploads.length ? await saveFiles(uploads) : [];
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
        assetIds,
        impactDetails: s("impactDetails"),
        resolution: s("resolution"),
      },
      user.id,
      { files: stored, removeKeys: formData.getAll("removeFiles").map(String) },
    );
  } catch (err) {
    // The new files were stored before the save; they go again when it fails.
    if (stored.length) await removeFiles(stored);
    if (err instanceof MaintenanceError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/maintenance");
  redirect(`/maintenance/${saved.id}`);
}

export async function deleteMaintenanceAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "maintenance", "edit")) return { error: "You cannot change maintenance schedules." };
  await deleteSchedule(id);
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
    // The failed run is logged on the schedule; say why here too.
    if (err instanceof Error) {
      revalidatePath(`/maintenance/${id}`);
      return { error: `Nothing was raised: ${err.message}` };
    }
    throw err;
  }
  revalidatePath("/maintenance");
  revalidatePath(`/maintenance/${id}`);
  return { ok: true, message: `Raised ${what}.` };
}

/** Suspend or Activate, from the list's row menu or the record's Actions. */
export async function setMaintenanceActiveAction(id: string, active: boolean): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "maintenance", "edit")) return { error: "You cannot change maintenance schedules." };
  try {
    await setScheduleActive(id, active, user.id);
  } catch (err) {
    if (err instanceof MaintenanceError) return { error: err.message };
    throw err;
  }
  revalidatePath("/maintenance");
  revalidatePath(`/maintenance/${id}`);
  return { ok: true, message: active ? "Schedule activated." : "Schedule suspended." };
}

/** Deletes the schedules ticked on the list; the records they raised stay. */
export async function deleteMaintenancesAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "maintenance", "edit")) return { error: "You cannot change maintenance schedules." };
  const ids = [...new Set(formData.getAll("ids").map(String).filter(Boolean))];
  if (!ids.length) return { error: "Select the schedules to delete." };
  const found = await db.maintenanceSchedule.findMany({ where: { id: { in: ids } }, select: { id: true } });
  for (const { id } of found) {
    await deleteSchedule(id);
    await db.auditLog.create({ data: { actorId: user.id, action: "maintenance.deleted", entityType: "MaintenanceSchedule", entityId: id } });
  }
  revalidatePath("/maintenance");
  return { ok: true, message: `Deleted ${found.length} schedule${found.length === 1 ? "" : "s"}.` };
}
