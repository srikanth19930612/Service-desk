"use server";

import { appTimeZone } from "@/lib/time";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import {
  addMaintenanceTaskFromTemplate,
  deleteMaintenanceTask,
  deleteSchedule,
  generateNow,
  MAINTENANCE_REQUEST_FIELDS,
  MaintenanceError,
  moveMaintenanceTask,
  saveMaintenanceTask,
  saveSchedule,
  setScheduleActive,
  type MaintenanceInput,
} from "@/lib/maintenance/service";
import { oneScheduleWhere, scheduleWhereFor } from "@/lib/maintenance/scope";
import { assetWhereFor } from "@/lib/assets/scope";
import { removeFiles, saveFiles, checkFiles } from "@/lib/storage";

const NOT_YOURS: FormState = { error: "You cannot change maintenance schedules." };

/** Phase 506: the schedule is one the person may change (lib/maintenance/scope.ts), not merely that they may change some. */
async function mayChange(user: CurrentUser, id: string) {
  const where = oneScheduleWhere(user, "edit", id);
  return Boolean(where && (await db.maintenanceSchedule.findFirst({ where, select: { id: true } })));
}

export async function saveMaintenanceAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (id ? !(await mayChange(user, id)) : !can(user, "maintenance", "edit")) return NOT_YOURS;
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
  const fileError = await checkFiles(uploads);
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
  if (!(await mayChange(user, id))) return NOT_YOURS;
  await deleteSchedule(id);
  await db.auditLog.create({ data: { actorId: user.id, action: "maintenance.deleted", entityType: "MaintenanceSchedule", entityId: id } });
  revalidatePath("/maintenance");
  redirect("/maintenance");
}

export async function generateNowAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChange(user, id))) return NOT_YOURS;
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
  if (!(await mayChange(user, id))) return NOT_YOURS;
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
  const scope = scheduleWhereFor(user, "edit");
  if (!scope) return NOT_YOURS;
  const ids = [...new Set(formData.getAll("ids").map(String).filter(Boolean))];
  if (!ids.length) return { error: "Select the schedules to delete." };
  const found = await db.maintenanceSchedule.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } });
  for (const { id } of found) {
    await deleteSchedule(id);
    await db.auditLog.create({ data: { actorId: user.id, action: "maintenance.deleted", entityType: "MaintenanceSchedule", entityId: id } });
  }
  revalidatePath("/maintenance");
  return { ok: true, message: `Deleted ${found.length} schedule${found.length === 1 ? "" : "s"}.` };
}

/** Adds or changes a task the schedule adds to each request it raises. */
export async function saveMaintenanceTaskAction(scheduleId: string, taskId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChange(user, scheduleId))) return NOT_YOURS;
  const raw = formToObject(formData);
  const s = (k: string) => (String(raw[k] ?? "").trim() === "" ? null : String(raw[k]).trim());
  try {
    await saveMaintenanceTask(
      scheduleId,
      taskId,
      {
        title: s("title") ?? "",
        description: s("description"),
        ownerId: s("ownerId"),
        groupId: s("groupId"),
        priorityId: s("priorityId"),
        taskTypeId: s("taskTypeId"),
        estimatedMinutes: s("estimatedMinutes"),
        dueInHours: s("dueInHours"),
        templateId: s("templateId"),
      },
      user.id,
    );
  } catch (err) {
    if (err instanceof MaintenanceError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath(`/maintenance/${scheduleId}`);
  if (taskId) redirect(`/maintenance/${scheduleId}?tab=tasks`);
  return { ok: true, message: "Task added." };
}

/** Copies a task template into the schedule's tasks. */
export async function addMaintenanceTaskFromTemplateAction(scheduleId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChange(user, scheduleId))) return NOT_YOURS;
  const templateId = String(formData.get("taskTemplateId") ?? "");
  if (!templateId) return { fieldErrors: { taskTemplateId: ["Choose a task template."] } };
  try {
    await addMaintenanceTaskFromTemplate(scheduleId, templateId, user.id);
  } catch (err) {
    if (err instanceof MaintenanceError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath(`/maintenance/${scheduleId}`);
  return { ok: true, message: "Task added from the template." };
}

export async function deleteMaintenanceTaskAction(scheduleId: string, taskId: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChange(user, scheduleId))) return NOT_YOURS;
  await deleteMaintenanceTask(scheduleId, taskId, user.id);
  revalidatePath(`/maintenance/${scheduleId}`);
  return { ok: true, message: "Task removed." };
}

/** Moves a task one place up or down the order the tasks are added in. */
export async function moveMaintenanceTaskAction(scheduleId: string, taskId: string, direction: "up" | "down"): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChange(user, scheduleId))) return NOT_YOURS;
  await moveMaintenanceTask(scheduleId, taskId, direction);
  revalidatePath(`/maintenance/${scheduleId}`);
  return { ok: true };
}
