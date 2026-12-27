// Preventive maintenance: schedules that raise a request, a change or a task on a recurrence.
// Recurrence reuses the tested window maths (time zones and daylight saving). Each run is
// claimed with a guarded update, and after downtime a schedule raises one record for the
// missed period, then jumps to its next future run.
import * as z from "zod";
import { DateTime } from "luxon";
import type { MaintenanceKind, Prisma } from "@/generated/prisma/client";
import { createScheduledActivity } from "@/lib/activities";
import { changeRef, createChange } from "@/lib/changes/service";
import { occurrences, type WindowDef } from "@/lib/changes/windows";
import { db } from "@/lib/db";
import { NUMBER_SEQUENCE } from "./numbering";
import { parseDefaults } from "@/lib/requests/form-fields";
import { recordHistory } from "@/lib/requests/history";
import { requestRef } from "@/lib/requests/refs";
import { createRequest, SYSTEM_ACTOR } from "@/lib/requests/service";
import { activeSettable } from "@/lib/automation/active-values";
import { SETTABLE_FIELDS } from "@/lib/requests/rules";
import { saveTask } from "@/lib/requests/service-extras";
import { linkRequestAsset } from "@/lib/cmdb/links";
import { getSetting } from "@/lib/settings";
import { readStoredFile, removeFiles, saveBuffer, storedFiles, type StoredFile } from "@/lib/storage";
export { storedFiles } from "@/lib/storage";

export class MaintenanceError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export const MAX_YEARLY_INTERVAL = 10;

export const MaintenanceSchema = z
  .object({
    name: z.string().trim().min(1, { error: "Enter a name." }).max(120),
    kind: z.enum(["REQUEST", "CHANGE", "TASK"]),
    subject: z.string().trim().min(1, { error: "Enter what each record is called." }).max(250),
    description: z.string().trim().max(10_000).nullish(),
    requesterId: z.string({ error: "Choose a requester." }).min(1, { error: "Choose a requester." }),
    templateId: z.string().min(1).nullish(),
    groupId: z.string().min(1).nullish(),
    technicianId: z.string().min(1).nullish(),
    priorityId: z.string().min(1).nullish(),
    changeTypeId: z.string().min(1).nullish(),
    startsAt: z.coerce.date({ error: "Pick the first run." }),
    recurrence: z.enum(["NONE", "DAILY", "WEEKLY", "MONTHLY", "YEARLY"]),
    interval: z.coerce.number().int().min(1).max(52).default(1),
    weekdays: z.array(z.coerce.number().int().min(1).max(7)).max(7).default([]),
    until: z.coerce.date().nullish(),
    timeZone: z.string().min(1),
    isActive: z.boolean().default(true),
    /** More request fields (site, category, impact...), as ids. Requests only. */
    requestFields: z.partialRecord(z.enum(["siteId", "categoryId", "subCategoryId", "itemId", "impactId", "urgencyId", "levelId", "modeId", "requestTypeId", "statusId"]), z.string().min(1)).default({}),
    /** Extra addresses told about each request raised. */
    emailsToNotify: z.array(z.email({ error: "Enter valid email addresses." })).max(20).default([]),
    /** Requests: assets linked to each request raised. */
    assetIds: z.array(z.string().min(1)).max(20, { error: "At most 20 assets." }).default([]),
    impactDetails: z.string().trim().max(2000).nullish(),
    /** Requests: the resolution each request starts with. */
    resolution: z.string().trim().max(50_000).nullish(),
  })
  .refine((m) => !m.until || m.until >= m.startsAt, { path: ["until"], error: "The end is before the first run." })
  // Runs are looked for up to ten years ahead.
  .refine((m) => m.recurrence !== "YEARLY" || m.interval <= MAX_YEARLY_INTERVAL, { path: ["interval"], error: `A yearly schedule repeats every ${MAX_YEARLY_INTERVAL} years at most.` });
export type MaintenanceInput = z.input<typeof MaintenanceSchema>;

/** At most this many tasks are added to each request raised. */
export const MAX_MAINTENANCE_TASKS = 20;

const optId = z.preprocess((v) => (v === "" ? null : v), z.string().min(1).nullish());
const optInt = (max: number, error: string) => z.preprocess((v) => (v === "" ? null : v), z.coerce.number({ error }).int({ error }).min(0, { error }).max(max, { error }).nullish());

/** A task the schedule adds to each request it raises (the record's Tasks tab). */
export const MaintenanceTaskSchema = z.object({
  title: z.string().trim().min(1, { error: "Enter a title." }).max(250),
  description: z.string().trim().max(5000).nullish(),
  ownerId: optId,
  groupId: optId,
  priorityId: optId,
  taskTypeId: optId,
  templateId: optId,
  estimatedMinutes: optInt(60 * 24 * 365, "Enter the minutes as a whole number."),
  dueInHours: optInt(24 * 365, "Enter the hours as a whole number, up to a year."),
});
export type MaintenanceTaskInput = z.input<typeof MaintenanceTaskSchema>;

/** The request fields a schedule can set, with the table each id must exist in. */
export const MAINTENANCE_REQUEST_FIELDS = [
  ["siteId", "Site", "site"],
  ["categoryId", "Category", "category"],
  ["subCategoryId", "Sub category", "subCategory"],
  ["itemId", "Item", "item"],
  ["impactId", "Impact", "impact"],
  ["urgencyId", "Urgency", "urgency"],
  ["levelId", "Level", "level"],
  ["modeId", "Mode", "mode"],
  ["requestTypeId", "Request type", "requestType"],
  ["statusId", "Status", "status"],
] as const;

/**
 * Fills the variables a schedule's subject and description may use, in the schedule's time
 * zone: $date, $day (weekday), $month, $year, $time and $schedule (its name). Pure.
 */
export function expandMaintenanceText(text: string, at: Date, timeZone: string, scheduleName: string) {
  const d = DateTime.fromJSDate(at, { zone: timeZone });
  const vars: Record<string, string> = {
    date: d.toFormat("yyyy-LL-dd"),
    day: d.toFormat("cccc"),
    month: d.toFormat("LLLL"),
    year: d.toFormat("yyyy"),
    time: d.toFormat("HH:mm"),
    schedule: scheduleName,
  };
  return text.replace(/\$(date|day|month|year|time|schedule)\b/g, (_, k: string) => vars[k]);
}

/**
 * The category, sub category and item a raised request will have: the schedule's values,
 * then the template's defaults (or the default service request template's, as raise() asks
 * createRequest for one when the schedule names none) for whatever is left empty.
 */
async function requestChain(templateId: string | null, rf: Partial<Record<string, string>>) {
  const template = templateId
    ? await db.requestTemplate.findUnique({ where: { id: templateId }, select: { defaults: true } })
    : await db.requestTemplate.findFirst({ where: { kind: "SERVICE_REQUEST", isDefault: true, isActive: true }, select: { defaults: true } });
  const defaults = parseDefaults(template?.defaults) as Record<string, unknown>;
  const pick = (k: "categoryId" | "subCategoryId" | "itemId") => rf[k] || (typeof defaults[k] === "string" && defaults[k] ? (defaults[k] as string) : null);
  return { categoryId: pick("categoryId"), subCategoryId: pick("subCategoryId"), itemId: pick("itemId") };
}

type Timing = { startsAt: Date; recurrence: WindowDef["recurrence"]; interval: number; weekdays: number[]; until: Date | null; timeZone: string };

/** The first run strictly after `after`, or null when there is none left. Pure. */
export function nextRunAfter(t: Timing, after: Date): Date | null {
  const def: WindowDef = { id: "m", name: "m", kind: "FREEZE", durationMinutes: 1, changeTypeIds: [], isActive: true, ...t };
  if (t.recurrence === "NONE") return t.startsAt > after ? t.startsAt : null;
  // Look ahead in steps so monthly and yearly schedules (every ten years at most) are found.
  for (const days of [40, 400, 3700]) {
    const hit = occurrences(def, after, new Date(after.getTime() + days * 86_400_000)).find((o) => o.start > after);
    if (hit) return hit.start;
  }
  return null;
}

/** Every run between two times (for the calendar). Pure. */
export function runsBetween(t: Timing, from: Date, to: Date): Date[] {
  if (t.recurrence === "NONE") return t.startsAt >= from && t.startsAt < to ? [t.startsAt] : [];
  const def: WindowDef = { id: "m", name: "m", kind: "FREEZE", durationMinutes: 1, changeTypeIds: [], isActive: true, ...t };
  return occurrences(def, from, to)
    .map((o) => o.start)
    .filter((d) => d >= from && d < to);
}

/** The next number of a kind (RQM-, CHM-, TKM-), from its own sequence (Phase 255: set forward in Maintenance settings). */
async function nextScheduleNumber(kind: MaintenanceKind) {
  const [{ nextval }] = await db.$queryRawUnsafe<{ nextval: bigint }[]>(`SELECT nextval('${NUMBER_SEQUENCE[kind]}')`);
  return Number(nextval);
}

async function audit(tx: Prisma.TransactionClient | typeof db, id: string, actorId: string | null, action: string, detail?: string) {
  await tx.auditLog.create({ data: { actorId, actorType: actorId ? "user" : "system", action, entityType: "MaintenanceSchedule", entityId: id, changes: detail ? { detail } : undefined } });
}

/**
 * Saves a schedule. `files` are new attachments (already stored) and `removeKeys` the stored
 * ones to drop; both apply to requests only, and the schedule's files are copied onto each
 * request it raises, so every request owns its own copy.
 */
export async function saveSchedule(id: string | null, input: MaintenanceInput, actorId: string, options: { files?: StoredFile[]; removeKeys?: string[] } = {}) {
  const r = MaintenanceSchema.safeParse(input);
  if (!r.success) throw new MaintenanceError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const data = r.data;
  if (data.kind !== "CHANGE" && data.changeTypeId) data.changeTypeId = null;
  if (data.kind === "TASK" && !data.technicianId && !data.groupId) throw new MaintenanceError("A task needs a technician or a group to own it.", { technicianId: ["Choose a technician or a group."] });
  const before = id ? await db.maintenanceSchedule.findUnique({ where: { id }, select: { attachments: true } }) : null;
  const kept = storedFiles(before?.attachments).filter((f) => !options.removeKeys?.includes(f.storageKey));
  let attachments = [...kept, ...(options.files ?? [])];
  if (data.kind !== "REQUEST") {
    data.requestFields = {};
    data.emailsToNotify = [];
    data.assetIds = [];
    data.impactDetails = null;
    data.resolution = null;
    attachments = [];
  }
  const { maxFiles, maxTotalMb } = await getSetting("fileRules");
  if (attachments.length > maxFiles) throw new MaintenanceError(`At most ${maxFiles} attachments.`, { files: [`At most ${maxFiles} attachments.`] });
  // Every request raised gets a copy, so the schedule keeps to the limit of one upload.
  if (attachments.reduce((n, f) => n + f.size, 0) > maxTotalMb * 1024 * 1024) {
    throw new MaintenanceError(`Attachments may total ${maxTotalMb} MB at most.`, { files: [`Attachments may total ${maxTotalMb} MB at most.`] });
  }
  // A request starts in a status of its own life; completed ones would skip the work.
  if (data.requestFields.statusId) {
    const status = await db.status.findUnique({ where: { id: data.requestFields.statusId }, select: { statusType: true, isActive: true } });
    if (!status?.isActive || status.statusType === "COMPLETED") throw new MaintenanceError("Choose a status that is not a completed one.", { rf_statusId: ["Choose an open, in-progress or on-hold status."] });
  }
  if (data.assetIds.length) {
    const live = await db.asset.count({ where: { id: { in: data.assetIds }, isDeleted: false } });
    if (live !== new Set(data.assetIds).size) throw new MaintenanceError("Choose assets that still exist.", { assetIds: ["Choose assets that still exist."] });
  }
  for (const [key, label, table] of MAINTENANCE_REQUEST_FIELDS) {
    const value = data.requestFields[key];
    if (!value) continue;
    const delegate = (db as unknown as Record<string, { findUnique: (a: object) => Promise<object | null> }>)[table];
    if (!(await delegate.findUnique({ where: { id: value }, select: { id: true } }))) throw new MaintenanceError(`Choose a ${label.toLowerCase()}.`, { [`rf_${key}`]: [`Choose a ${label.toLowerCase()}.`] });
  }
  // The same chain rule as requests (a sub category of the category, an item of the sub
  // category), on the values each run will really use: the schedule's, then the template's
  // defaults for what it leaves empty, as createRequest fills them.
  if (data.kind === "REQUEST") {
    const chain = await requestChain(data.templateId ?? null, data.requestFields);
    if (chain.subCategoryId) {
      const sub = await db.subCategory.findUnique({ where: { id: chain.subCategoryId }, select: { categoryId: true } });
      if (sub?.categoryId !== chain.categoryId) {
        throw new MaintenanceError("The sub category does not belong to the category (the template fills in what the schedule leaves empty).", { [data.requestFields.subCategoryId ? "rf_subCategoryId" : "rf_categoryId"]: ["Pick a sub category of the chosen category."] });
      }
    }
    if (chain.itemId) {
      const item = await db.item.findUnique({ where: { id: chain.itemId }, select: { subCategoryId: true } });
      if (item?.subCategoryId !== chain.subCategoryId) {
        throw new MaintenanceError("The item does not belong to the sub category (the template fills in what the schedule leaves empty).", { [data.requestFields.itemId ? "rf_itemId" : "rf_subCategoryId"]: ["Pick an item of the chosen sub category."] });
      }
    }
  }
  const requester = await db.user.findUnique({ where: { id: data.requesterId }, select: { isActive: true } });
  if (!requester?.isActive) throw new MaintenanceError("The requester must be an active person.", { requesterId: ["Choose an active person."] });
  // The first run counts if it is still ahead.
  const nextRunAt = data.startsAt > new Date() ? data.startsAt : nextRunAfter({ ...data, until: data.until ?? null }, new Date());
  // Saving clears a failed last run: the schedule has been looked at and fixed.
  const row = { ...data, assetIds: [...new Set(data.assetIds)], attachments: attachments as unknown as Prisma.InputJsonValue, weekdays: data.recurrence === "WEEKLY" ? data.weekdays : [], nextRunAt, lastRunFailed: false };
  // A new schedule, or one moved to another kind, takes the next number of its kind.
  const kindBefore = id ? (await db.maintenanceSchedule.findUnique({ where: { id }, select: { kind: true } }))?.kind : null;
  const saved = id
    ? await db.maintenanceSchedule.update({ where: { id }, data: { ...row, ...(kindBefore !== data.kind ? { number: await nextScheduleNumber(data.kind) } : {}) } })
    : await db.maintenanceSchedule.create({ data: { ...row, number: await nextScheduleNumber(data.kind), createdById: actorId } });
  if (data.kind !== "REQUEST") await db.maintenanceTask.deleteMany({ where: { scheduleId: saved.id } });
  await audit(db, saved.id, actorId, id ? "maintenance.updated" : "maintenance.created");
  // Files no longer on the schedule go from storage (the requests raised keep their own copies).
  const gone = storedFiles(before?.attachments).filter((f) => !attachments.some((a) => a.storageKey === f.storageKey));
  if (gone.length) await removeFiles(gone);
  return saved;
}

/** Deletes a schedule and its own files; the requests it raised keep theirs. */
export async function deleteSchedule(id: string) {
  const s = await db.maintenanceSchedule.delete({ where: { id } });
  await removeFiles(storedFiles(s.attachments));
}

/**
 * Adds or changes one of a request schedule's tasks. Its owner must be an active technician
 * and, with a group, one of that group; references are checked here as the form posts ids.
 */
export async function saveMaintenanceTask(scheduleId: string, taskId: string | null, input: MaintenanceTaskInput, actorId: string) {
  const r = MaintenanceTaskSchema.safeParse(input);
  if (!r.success) throw new MaintenanceError("Check the task fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const data = r.data;
  const schedule = await db.maintenanceSchedule.findUnique({ where: { id: scheduleId }, select: { kind: true, _count: { select: { tasks: true } } } });
  if (!schedule) throw new MaintenanceError("That schedule no longer exists.");
  if (schedule.kind !== "REQUEST") throw new MaintenanceError("Only request maintenance adds tasks to what it raises.");
  const before = taskId ? await db.maintenanceTask.findFirst({ where: { id: taskId, scheduleId } }) : null;
  if (taskId && !before) throw new MaintenanceError("That task is no longer on this schedule.");
  if (!taskId && schedule._count.tasks >= MAX_MAINTENANCE_TASKS) throw new MaintenanceError(`A schedule adds ${MAX_MAINTENANCE_TASKS} tasks at most.`);
  if (data.ownerId) {
    const owner = await db.user.findUnique({ where: { id: data.ownerId }, select: { isActive: true, userType: true } });
    if (!owner?.isActive || owner.userType !== "TECHNICIAN") throw new MaintenanceError("Choose an active technician.", { ownerId: ["Choose an active technician."] });
    if (data.groupId) {
      const member = await db.technicianGroup.count({ where: { id: data.groupId, members: { some: { userId: data.ownerId } } } });
      if (!member) throw new MaintenanceError("The owner is not in that group.", { ownerId: ["Choose a technician of the group, or no group."] });
    }
  }
  const refs = [
    ["groupId", "group", db.technicianGroup],
    ["priorityId", "priority", db.priority],
    ["taskTypeId", "task type", db.taskType],
    ["templateId", "task template", db.taskTemplate],
  ] as const;
  for (const [key, label, table] of refs) {
    const value = data[key];
    if (value && !(await (table as unknown as { findUnique: (a: object) => Promise<object | null> }).findUnique({ where: { id: value }, select: { id: true } }))) {
      throw new MaintenanceError(`Choose a ${label}.`, { [key]: [`Choose a ${label}.`] });
    }
  }
  const row = { ...data, description: data.description ?? null };
  const saved = before
    ? await db.maintenanceTask.update({ where: { id: before.id }, data: row })
    : await db.maintenanceTask.create({ data: { ...row, scheduleId, sortOrder: ((await db.maintenanceTask.aggregate({ where: { scheduleId }, _max: { sortOrder: true } }))._max.sortOrder ?? -1) + 1 } });
  await audit(db, scheduleId, actorId, before ? "maintenance.task_updated" : "maintenance.task_added", saved.title);
  return saved;
}

/** Copies a task template into a request schedule's tasks (its title, group, priority, type, effort and due time). */
export async function addMaintenanceTaskFromTemplate(scheduleId: string, templateId: string, actorId: string) {
  const t = await db.taskTemplate.findUnique({ where: { id: templateId } });
  if (!t?.isActive) throw new MaintenanceError("That task template is no longer available.");
  return saveMaintenanceTask(
    scheduleId,
    null,
    { title: t.title, description: t.description, groupId: t.groupId, priorityId: t.priorityId, taskTypeId: t.taskTypeId, estimatedMinutes: t.estimatedMinutes, dueInHours: t.dueInHours, templateId: t.id },
    actorId,
  );
}

export async function deleteMaintenanceTask(scheduleId: string, taskId: string, actorId: string) {
  const t = await db.maintenanceTask.findFirst({ where: { id: taskId, scheduleId } });
  if (!t) return;
  await db.maintenanceTask.delete({ where: { id: t.id } });
  await audit(db, scheduleId, actorId, "maintenance.task_deleted", t.title);
}

/** Moves a task one place up or down the order it is added in. */
export async function moveMaintenanceTask(scheduleId: string, taskId: string, direction: "up" | "down") {
  const tasks = await db.maintenanceTask.findMany({ where: { scheduleId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } });
  const i = tasks.findIndex((t) => t.id === taskId);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= tasks.length) return;
  [tasks[i], tasks[j]] = [tasks[j], tasks[i]];
  await db.$transaction(tasks.map((t, k) => db.maintenanceTask.update({ where: { id: t.id }, data: { sortOrder: k } })));
}

/**
 * Adds the schedule's tasks to a request it raised, in order, due the set hours after the run.
 * The request stands either way: a task that cannot be added (an owner since deactivated is
 * left out, the task goes to the group) is noted on the schedule's history instead.
 */
async function addScheduleTasks(scheduleId: string, requestId: string, now: Date) {
  const tasks = await db.maintenanceTask.findMany({ where: { scheduleId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { owner: { select: { isActive: true } } } });
  for (const t of tasks) {
    try {
      await saveTask(
        requestId,
        null,
        {
          title: t.title,
          description: t.description,
          ownerId: t.owner?.isActive ? t.ownerId : null,
          groupId: t.groupId,
          priorityId: t.priorityId,
          taskTypeId: t.taskTypeId,
          estimatedMinutes: t.estimatedMinutes,
          dueAt: t.dueInHours ? new Date(now.getTime() + t.dueInHours * 3_600_000) : null,
          templateId: t.templateId,
        },
        SYSTEM_ACTOR,
      );
    } catch (err) {
      await audit(db, scheduleId, null, "maintenance.task_failed", `${t.title}: ${err instanceof Error ? err.message.slice(0, 200) : "Unknown error"}`);
    }
  }
}

/** Copies the schedule's files for one request, so deleting a request's file never touches another. */
async function copyFiles(files: StoredFile[]) {
  const copies: StoredFile[] = [];
  for (const f of files) {
    try {
      copies.push(await saveBuffer(f.fileName, f.mimeType, await readStoredFile(f.storageKey), { scan: false }));
    } catch {
      // A file gone from storage (cleaned up, a restore without files): say which, keep nothing.
      await removeFiles(copies);
      throw new MaintenanceError(`The file ${f.fileName} is missing from this schedule. Remove it and save the schedule again.`);
    }
  }
  return copies;
}

/** `label` is what the schedule's history keeps, always in this form ("request #35"). */
type Raised = { label: string; id: string; number: number | null };

/** Raises the record for one run. Goes through the normal services so SLAs, rules and auto-assign apply. */
async function raise(s: Prisma.MaintenanceScheduleGetPayload<{ include: { template: true; requester: { select: { name: true } } } }>, now: Date): Promise<Raised> {
  const subject = expandMaintenanceText(s.subject, now, s.timeZone, s.name).slice(0, 250);
  const description = s.description ? expandMaintenanceText(s.description, now, s.timeZone, s.name) : s.description;
  s = { ...s, subject, description };
  if (s.kind === "TASK") {
    // Due a day after the run, so it shows on the owner's task list straight away.
    const a = await createScheduledActivity(
      { title: s.subject, description: s.description, ownerId: s.technicianId, groupId: s.groupId, dueAt: new Date(now.getTime() + 86_400_000) },
      `Maintenance schedule "${s.name}"`,
    );
    return { label: `task "${a.title}"`, id: a.id, number: null };
  }
  // Phase 299: a request or change the schedule raises gets only values still switched on; a technician
  // switched off since is left out (the record goes to the group, or to auto-assign), as are a group,
  // priority, change type or request field switched off since. A task (an activity) still fails its run
  // for an owner switched off, so the schedule shows it (Phase 152).
  const stored = (s.requestFields ?? {}) as Record<string, string>;
  const storedSettable = Object.fromEntries(Object.entries(stored).filter(([k]) => k in SETTABLE_FIELDS));
  const kept = (await activeSettable(db, { ...storedSettable, groupId: s.groupId, technicianId: s.technicianId, priorityId: s.priorityId })).set;
  const requestFields = { ...Object.fromEntries(Object.entries(stored).filter(([k]) => !(k in SETTABLE_FIELDS))), ...Object.fromEntries(Object.entries(kept).filter(([k]) => k in storedSettable)) };
  const changeTypeId = s.changeTypeId && (await db.changeType.findFirst({ where: { id: s.changeTypeId, isActive: true }, select: { id: true } })) ? s.changeTypeId : null;
  s = { ...s, groupId: kept.groupId ?? null, technicianId: kept.technicianId ?? null, priorityId: kept.priorityId ?? null, changeTypeId, requestFields };
  if (s.kind === "CHANGE") {
    const { change } = await createChange(
      { title: s.subject, description: s.description, changeTypeId: s.changeTypeId, groupId: s.groupId, ownerId: s.technicianId, requesterId: s.requesterId, priorityId: s.priorityId },
      { id: null, name: "Maintenance schedule", type: "system" },
      { canChooseWorkflow: false },
    );
    return { label: `change #${change.number}`, id: change.id, number: change.number };
  }
  const request = await createRequest(
    {
      kind: s.template?.kind ?? "SERVICE_REQUEST",
      templateId: s.templateId,
      subject: s.subject,
      description: s.description ?? "",
      requesterId: s.requesterId,
      groupId: s.groupId,
      technicianId: s.technicianId,
      priorityId: s.priorityId,
      ...((s.requestFields ?? {}) as Record<string, string>),
      emailsToNotify: s.emailsToNotify,
      impactDetails: s.impactDetails,
      resolution: s.resolution,
    },
    SYSTEM_ACTOR,
    // createRequest removes the copies again if the request cannot be raised.
    { source: "console", files: await copyFiles(storedFiles(s.attachments)) },
  );
  // Marks the request as raised by maintenance (the "From maintenance" view reads this).
  await recordHistory(db, request.id, SYSTEM_ACTOR, "maintenance.raised", { title: s.name });
  // Assets trashed since the schedule was saved are left out.
  const assets = s.assetIds.length ? await db.asset.findMany({ where: { id: { in: s.assetIds }, isDeleted: false }, select: { id: true } }) : [];
  for (const a of assets) await linkRequestAsset(request.id, a.id, SYSTEM_ACTOR, true);
  await addScheduleTasks(s.id, request.id, now);
  return { label: `request #${request.number}`, id: request.id, number: request.number };
}

export async function runDueMaintenance(now = new Date(), batch = 20) {
  const due = await db.maintenanceSchedule.findMany({
    where: { isActive: true, nextRunAt: { lte: now } },
    include: { template: true, requester: { select: { name: true } } },
    orderBy: { nextRunAt: "asc" },
    take: batch,
  });
  let raised = 0;
  for (const s of due) {
    const next = nextRunAfter(s, now);
    const claim = await db.maintenanceSchedule.updateMany({
      where: { id: s.id, nextRunAt: s.nextRunAt, isActive: true },
      data: { nextRunAt: next, lastRunAt: now, runCount: { increment: 1 } },
    });
    if (claim.count !== 1) continue;
    try {
      const what = await raise(s, now);
      await audit(db, s.id, null, "maintenance.run", `Raised ${what.label}`);
      await logRun(s, now, false, what);
      raised++;
    } catch (err) {
      // The run is spent; record why nothing was raised so someone can fix the schedule.
      const reason = err instanceof Error ? err.message.slice(0, 300) : "Unknown error";
      await audit(db, s.id, null, "maintenance.failed", reason);
      await logRun(s, now, false, reason);
    }
  }
  return { due: due.length, raised };
}

/**
 * Raises one record now, outside the schedule; the next scheduled run is unchanged. Claimed on
 * lastRunAt like a scheduled run, so a double click raises one record.
 */
export async function generateNow(id: string, actorId: string, now = new Date()) {
  const s = await db.maintenanceSchedule.findUnique({ where: { id }, include: { template: true, requester: { select: { name: true } } } });
  if (!s) throw new MaintenanceError("That schedule no longer exists.");
  if (s.lastRunAt && now.getTime() - s.lastRunAt.getTime() < 10_000) throw new MaintenanceError("This schedule raised a record a moment ago.");
  const claim = await db.maintenanceSchedule.updateMany({ where: { id, lastRunAt: s.lastRunAt }, data: { lastRunAt: now, runCount: { increment: 1 } } });
  if (claim.count !== 1) throw new MaintenanceError("This schedule raised a record a moment ago.");
  let what: Raised;
  try {
    what = await raise(s, now);
  } catch (err) {
    // Counted as a run above, so it is logged as a failed one too.
    const reason = err instanceof Error ? err.message.slice(0, 300) : "Unknown error";
    await audit(db, s.id, actorId, "maintenance.failed", reason);
    await logRun(s, now, true, reason);
    throw err;
  }
  await audit(db, s.id, actorId, "maintenance.generated", `Raised ${what.label}`);
  await logRun(s, now, true, what);
  // Phase 509: the person is told its reference.
  if (what.number === null) return what.label;
  return s.kind === "CHANGE" ? `change ${await changeRef(what.number)}` : `request ${await requestRef(what.number)}`;
}

/** Logs a run (the record raised, or why not) and keeps the schedule's last outcome. */
async function logRun(s: { id: string; kind: MaintenanceKind }, at: Date, manual: boolean, result: Raised | string) {
  const ok = typeof result !== "string";
  await db.$transaction([
    db.maintenanceRun.create({ data: { scheduleId: s.id, ranAt: at, manual, ok, error: ok ? null : result, recordType: s.kind, recordId: ok ? result.id : null, recordNumber: ok ? result.number : null } }),
    db.maintenanceSchedule.update({ where: { id: s.id }, data: { lastRunFailed: !ok } }),
  ]);
}

/**
 * Suspends or activates a schedule. Activating works out the next run from now, so one whose
 * run passed while it was suspended does not fire the moment it is turned back on.
 */
export async function setScheduleActive(id: string, active: boolean, actorId: string, now = new Date()) {
  const s = await db.maintenanceSchedule.findUnique({ where: { id } });
  if (!s) throw new MaintenanceError("That schedule no longer exists.");
  if (s.isActive === active) return s;
  const nextRunAt = active ? (s.startsAt > now ? s.startsAt : nextRunAfter(s, now)) : s.nextRunAt;
  const saved = await db.maintenanceSchedule.update({ where: { id }, data: { isActive: active, nextRunAt } });
  await audit(db, id, actorId, active ? "maintenance.activated" : "maintenance.suspended");
  return saved;
}
