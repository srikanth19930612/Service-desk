// Task fields shared by every kind of task: request tasks, tasks on problems / changes /
// releases (WorkTask), project tasks and standalone tasks (Activity). One schema, one form
// reader and one "may this task be completed?" check, so the four task tables behave alike.
//
// Task closure rules (Setup > Closure rules > Task) list the fields that must be filled
// before a task is completed. Only a person completing a task is held back: automation and
// cancelling are not.
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { fromLocalInput } from "@/lib/local-time";

/** Modules a task template can be offered in (empty list on a template: all of them). */
export const TASK_TEMPLATE_MODULES = ["REQUEST", "PROBLEM", "CHANGE", "RELEASE", "PROJECT", "GENERAL"] as const;
export const TASK_TEMPLATE_MODULE_LABEL: Record<(typeof TASK_TEMPLATE_MODULES)[number], string> = {
  REQUEST: "Requests",
  PROBLEM: "Problems",
  CHANGE: "Changes",
  RELEASE: "Releases",
  PROJECT: "Projects",
  GENERAL: "Standalone tasks",
};

/** "Notify before scheduled start" choices, in minutes. */
export const NOTIFY_BEFORE: { value: number; label: string }[] = [
  { value: 15, label: "15 minutes" },
  { value: 30, label: "30 minutes" },
  { value: 45, label: "45 minutes" },
  { value: 60, label: "1 hour" },
  { value: 120, label: "2 hours" },
  { value: 360, label: "6 hours" },
  { value: 720, label: "12 hours" },
  { value: 1440, label: "1 day" },
  { value: 2880, label: "2 days" },
  { value: 10080, label: "1 week" },
];

const optDate = z.preprocess((v) => (v === "" || v === undefined ? undefined : v === null ? null : v instanceof Date ? v : new Date(String(v))), z.date({ error: "Pick a date and time." }).nullish());
const optId = z.preprocess((v) => (v === "" ? null : v), z.string().min(1).nullish());
const optInt = (max: number) => z.preprocess((v) => (v === "" ? null : v), z.coerce.number().int().min(0).max(max).nullish());

/** The shared fields; every one is optional and only written when present. */
export const TaskFieldsSchema = z
  .object({
    priorityId: optId,
    taskTypeId: optId,
    groupId: optId,
    scheduledStart: optDate,
    scheduledEnd: optDate,
    actualStart: optDate,
    actualEnd: optDate,
    estimatedMinutes: optInt(60 * 24 * 365),
    percentComplete: optInt(100),
    additionalCost: z.preprocess(
      (v) => (v === "" ? null : v),
      z
        .union([z.number(), z.string(), z.instanceof(Prisma.Decimal)])
        .nullish()
        .transform((v, ctx) => {
          if (v === null || v === undefined) return v;
          const n = Number(v);
          if (!Number.isFinite(n) || n < 0) {
            ctx.addIssue({ code: "custom", message: "Enter an amount such as 120.00." });
            return z.NEVER;
          }
          return new Prisma.Decimal(n.toFixed(2));
        }),
    ),
    notifyBeforeMinutes: z.preprocess(
      (v) => (v === "" || v === "0" ? null : v),
      z.coerce
        .number()
        .int()
        .refine((n) => NOTIFY_BEFORE.some((o) => o.value === n), { error: "Choose how early to notify." })
        .nullish(),
    ),
    /** The reference's "Notify Before Schedule End": the same choices, before the scheduled end. */
    notifyBeforeEndMinutes: z.preprocess(
      (v) => (v === "" || v === "0" ? null : v),
      z.coerce
        .number()
        .int()
        .refine((n) => NOTIFY_BEFORE.some((o) => o.value === n), { error: "Choose how early to notify." })
        .nullish(),
    ),
  })
  .partial();
export type TaskFields = z.output<typeof TaskFieldsSchema>;
export const TASK_FIELD_KEYS = Object.keys(TaskFieldsSchema.shape) as (keyof TaskFields)[];

/** End-before-start checks for the dates given (merged with what is stored). */
export function taskDateErrors(t: Partial<Record<"scheduledStart" | "scheduledEnd" | "actualStart" | "actualEnd", Date | null | undefined>>) {
  const errors: Record<string, string[]> = {};
  if (t.scheduledStart && t.scheduledEnd && t.scheduledEnd < t.scheduledStart) errors.scheduledEnd = ["The scheduled end is before the start."];
  if (t.actualStart && t.actualEnd && t.actualEnd < t.actualStart) errors.actualEnd = ["The actual end is before the start."];
  return Object.keys(errors).length ? errors : null;
}

/**
 * The shared fields present in a submitted form. Dates come from datetime-local inputs (the
 * user's time zone); effort comes as days / hours / minutes boxes and is stored in minutes.
 * Keys not on the form are left out so a partial form never clears them.
 */
export function readTaskFields(formData: FormData, timeZone?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of ["priorityId", "taskTypeId", "groupId", "percentComplete", "additionalCost", "notifyBeforeMinutes", "notifyBeforeEndMinutes"]) {
    // An empty choice means "none" (null), never an empty id.
    if (formData.has(key)) out[key] = String(formData.get(key) ?? "").trim() || null;
  }
  for (const key of ["scheduledStart", "scheduledEnd", "actualStart", "actualEnd"]) {
    if (!formData.has(key)) continue;
    const v = String(formData.get(key) ?? "").trim();
    out[key] = v ? fromLocalInput(v, timeZone) : null;
  }
  if (formData.has("effortDays") || formData.has("effortHours") || formData.has("effortMinutes")) {
    const n = (k: string) => Math.max(0, Math.floor(Number(String(formData.get(k) ?? "0")) || 0));
    const total = n("effortDays") * 24 * 60 + n("effortHours") * 60 + n("effortMinutes");
    out.estimatedMinutes = total || null;
  }
  return out;
}

/**
 * The task's own fields the form sent (title, description, owner, type, due). Fields the form
 * did not show are left out, so a task layout that hides one keeps its value on save.
 * `due` turns the date and time field's text into what the caller stores.
 */
export function readTaskBase(formData: FormData, due: (v: string) => unknown = (v) => v): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (formData.has("title")) out.title = String(formData.get("title") ?? "");
  if (formData.has("description")) {
    const v = String(formData.get("description") ?? "");
    out.description = v.trim() ? v : null;
  }
  for (const key of ["ownerId", "taskTypeId"]) if (formData.has(key)) out[key] = String(formData.get(key) ?? "").trim() || null;
  if (formData.has("dueAt")) {
    const v = String(formData.get("dueAt") ?? "").trim();
    out.dueAt = v ? due(v) : null;
  }
  return out;
}

/** "2d 3h 15m" for an effort in minutes. */
export function formatEffort(minutes: number | null | undefined) {
  if (!minutes) return "";
  const d = Math.floor(minutes / (24 * 60));
  const h = Math.floor((minutes % (24 * 60)) / 60);
  const m = minutes % 60;
  return [d ? `${d}d` : "", h ? `${h}h` : "", m ? `${m}m` : ""].filter(Boolean).join(" ");
}

/** Fields a task closure rule can make mandatory, with how to tell whether a task has it. */
export const TASK_CLOSE_FIELDS = [
  { key: "estimatedEffort", label: "Estimated effort" },
  { key: "group", label: "Group" },
  { key: "priority", label: "Priority" },
  { key: "owner", label: "Owner" },
  { key: "scheduledStart", label: "Scheduled start time" },
  { key: "scheduledEnd", label: "Scheduled end time" },
  { key: "actualStart", label: "Actual start time" },
  { key: "actualEnd", label: "Actual end time" },
  { key: "taskType", label: "Task type" },
  { key: "description", label: "Description" },
  { key: "additionalCost", label: "Additional cost" },
] as const;
export type TaskCloseField = (typeof TASK_CLOSE_FIELDS)[number]["key"];
export const TASK_CLOSE_KEYS = TASK_CLOSE_FIELDS.map((f) => f.key) as [TaskCloseField, ...TaskCloseField[]];

/** What the closing check needs to know about a task, whichever table it lives in. */
export type TaskLike = {
  ownerId?: string | null;
  groupId?: string | null;
  priorityId?: string | null;
  taskTypeId?: string | null;
  description?: string | null;
  scheduledStart?: Date | null;
  scheduledEnd?: Date | null;
  actualStart?: Date | null;
  actualEnd?: Date | null;
  estimatedMinutes?: number | null;
  additionalCost?: Prisma.Decimal | number | string | null;
};

const FILLED: Record<TaskCloseField, (t: TaskLike) => boolean> = {
  estimatedEffort: (t) => Boolean(t.estimatedMinutes),
  group: (t) => Boolean(t.groupId),
  priority: (t) => Boolean(t.priorityId),
  owner: (t) => Boolean(t.ownerId),
  scheduledStart: (t) => Boolean(t.scheduledStart),
  scheduledEnd: (t) => Boolean(t.scheduledEnd),
  actualStart: (t) => Boolean(t.actualStart),
  actualEnd: (t) => Boolean(t.actualEnd),
  taskType: (t) => Boolean(t.taskTypeId),
  description: (t) => Boolean(t.description?.trim()),
  additionalCost: (t) => t.additionalCost !== null && t.additionalCost !== undefined && String(t.additionalCost) !== "",
};

/** Labels of the mandatory fields this task still lacks (empty: it may be completed). */
export function missingToComplete(task: TaskLike, required: readonly string[]): string[] {
  return TASK_CLOSE_FIELDS.filter((f) => required.includes(f.key) && !FILLED[f.key](task)).map((f) => f.label);
}

/** One sentence naming what is missing, for the error shown beside the task. */
export function completeMessage(missing: string[]) {
  return `Fill in ${missing.join(", ")} before completing this task.`;
}
