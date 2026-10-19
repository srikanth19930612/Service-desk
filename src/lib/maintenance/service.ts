// Preventive maintenance: schedules that raise a request or a change on a recurrence.
// Recurrence reuses the tested window maths (time zones and daylight saving). Each run is
// claimed with a guarded update, and after downtime a schedule raises one record for the
// missed period, then jumps to its next future run.
import * as z from "zod";
import { DateTime } from "luxon";
import type { Prisma } from "@/generated/prisma/client";
import { createScheduledActivity } from "@/lib/activities";
import { createChange } from "@/lib/changes/service";
import { occurrences, type WindowDef } from "@/lib/changes/windows";
import { db } from "@/lib/db";
import { parseDefaults } from "@/lib/requests/form-fields";
import { recordHistory } from "@/lib/requests/history";
import { createRequest, SYSTEM_ACTOR } from "@/lib/requests/service";

export class MaintenanceError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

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
    recurrence: z.enum(["NONE", "DAILY", "WEEKLY", "MONTHLY"]),
    interval: z.coerce.number().int().min(1).max(52).default(1),
    weekdays: z.array(z.coerce.number().int().min(1).max(7)).max(7).default([]),
    until: z.coerce.date().nullish(),
    timeZone: z.string().min(1),
    isActive: z.boolean().default(true),
    /** More request fields (site, category, impact...), as ids. Requests only. */
    requestFields: z.partialRecord(z.enum(["siteId", "categoryId", "subCategoryId", "itemId", "impactId", "urgencyId", "levelId", "modeId", "requestTypeId"]), z.string().min(1)).default({}),
    /** Extra addresses told about each request raised. */
    emailsToNotify: z.array(z.email({ error: "Enter valid email addresses." })).max(20).default([]),
  })
  .refine((m) => !m.until || m.until >= m.startsAt, { path: ["until"], error: "The end is before the first run." });
export type MaintenanceInput = z.input<typeof MaintenanceSchema>;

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
  // Look ahead in steps so a monthly or yearly-ish schedule is still found.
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

async function audit(tx: Prisma.TransactionClient | typeof db, id: string, actorId: string | null, action: string, detail?: string) {
  await tx.auditLog.create({ data: { actorId, actorType: actorId ? "user" : "system", action, entityType: "MaintenanceSchedule", entityId: id, changes: detail ? { detail } : undefined } });
}

export async function saveSchedule(id: string | null, input: MaintenanceInput, actorId: string) {
  const r = MaintenanceSchema.safeParse(input);
  if (!r.success) throw new MaintenanceError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const data = r.data;
  if (data.kind !== "CHANGE" && data.changeTypeId) data.changeTypeId = null;
  if (data.kind === "TASK" && !data.technicianId && !data.groupId) throw new MaintenanceError("A task needs a technician or a group to own it.", { technicianId: ["Choose a technician or a group."] });
  if (data.kind !== "REQUEST") {
    data.requestFields = {};
    data.emailsToNotify = [];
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
  const row = { ...data, weekdays: data.recurrence === "WEEKLY" ? data.weekdays : [], nextRunAt };
  const saved = id ? await db.maintenanceSchedule.update({ where: { id }, data: row }) : await db.maintenanceSchedule.create({ data: { ...row, createdById: actorId } });
  await audit(db, saved.id, actorId, id ? "maintenance.updated" : "maintenance.created");
  return saved;
}

/** Raises the record for one run. Goes through the normal services so SLAs, rules and auto-assign apply. */
async function raise(s: Prisma.MaintenanceScheduleGetPayload<{ include: { template: true; requester: { select: { name: true } } } }>, now: Date) {
  const subject = expandMaintenanceText(s.subject, now, s.timeZone, s.name).slice(0, 250);
  const description = s.description ? expandMaintenanceText(s.description, now, s.timeZone, s.name) : s.description;
  s = { ...s, subject, description };
  if (s.kind === "TASK") {
    // Due a day after the run, so it shows on the owner's task list straight away.
    const a = await createScheduledActivity(
      { title: s.subject, description: s.description, ownerId: s.technicianId, groupId: s.groupId, dueAt: new Date(now.getTime() + 86_400_000) },
      `Maintenance schedule "${s.name}"`,
    );
    return `task "${a.title}"`;
  }
  if (s.kind === "CHANGE") {
    const { change } = await createChange(
      { title: s.subject, description: s.description, changeTypeId: s.changeTypeId, groupId: s.groupId, ownerId: s.technicianId, requesterId: s.requesterId, priorityId: s.priorityId },
      { id: null, name: "Maintenance schedule", type: "system" },
      { canChooseWorkflow: false },
    );
    return `change #${change.number}`;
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
    },
    SYSTEM_ACTOR,
    { source: "console" },
  );
  // Marks the request as raised by maintenance (the "From maintenance" view reads this).
  await recordHistory(db, request.id, SYSTEM_ACTOR, "maintenance.raised", { title: s.name });
  return `request #${request.number}`;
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
      await audit(db, s.id, null, "maintenance.run", `Raised ${what}`);
      raised++;
    } catch (err) {
      // The run is spent; record why nothing was raised so someone can fix the schedule.
      await audit(db, s.id, null, "maintenance.failed", err instanceof Error ? err.message.slice(0, 300) : "Unknown error");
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
  const what = await raise(s, now);
  await audit(db, s.id, actorId, "maintenance.generated", `Raised ${what}`);
  return what;
}
