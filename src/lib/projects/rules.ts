// Phase 147: a project's own schedule and closure rules, as on the reference's project
// Settings tab. They are kept on the project (`settings`, all off by default) and applied by
// the project, milestone and task saves (service.ts, milestones.ts).
//
// What the reference showed when tried: Strict cannot be turned on while a milestone or task
// lies outside the project's schedule or has only one of its two scheduled dates; auto-close
// and "prevent closure" exclude each other; auto-closed children get the closing moment as
// their actual end and skip their own rules and notices; estimated hours added up from the
// tasks make the field read-only; with Restrict a closed item keeps only Reopen (and Delete).
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { diffFields } from "@/lib/requests/history";
import { LIVE_MILESTONE, LIVE_TASK } from "./trash";

type Tx = Prisma.TransactionClient;

/** A milestone's fields its history records, with their labels (the milestone save and the rules below). */
export const MILESTONE_FIELDS: Record<string, { label: string; ref?: string }> = {
  title: { label: "Title" },
  description: { label: "Description" },
  ownerId: { label: "Owner", ref: "user" },
  statusId: { label: "Status", ref: "projectStatus" },
  priorityId: { label: "Priority", ref: "priority" },
  startDate: { label: "Schedule start" },
  dueDate: { label: "Schedule end" },
  actualStart: { label: "Actual start" },
  actualEnd: { label: "Actual end" },
  estimatedHours: { label: "Estimated hours" },
  actualHours: { label: "Actual hours" },
  projectedEnd: { label: "Projected end" },
};

/** Who saved the project whose rules changed its milestones. */
export type RuleActor = { id: string | null };

/** Why the project's rules changed a milestone, as its history says. */
export const MOVED_WITH_PROJECT = "Moved with the project's schedule (auto-schedule)";
export const CLOSED_WITH_PROJECT = "Closed with the project (auto-close)";

/**
 * Phase 329: a change the project's rules make to a milestone goes in the milestone's own history,
 * field by field as its edit does, so a milestone page opened before it asks before putting the old
 * values back (Phase 276), and the History tab shows what moved it and why.
 */
export async function recordMilestoneChange(tx: Tx, milestoneId: string, by: RuleActor, before: Record<string, unknown>, after: Record<string, unknown>, detail: string) {
  const changes = await diffFields(tx, MILESTONE_FIELDS, before, after);
  if (!changes.length) return;
  await tx.auditLog.create({
    data: { actorId: by.id, actorType: by.id ? "user" : "system", action: "milestone.updated", entityType: "ProjectMilestone", entityId: milestoneId, changes: { changes, detail } as unknown as Prisma.InputJsonValue },
  });
}

export const PROJECT_RULES = [
  { key: "strict", group: "schedule", label: "Enable strict project management", help: "Milestones and tasks cannot start or end outside the project schedule." },
  {
    key: "autoSchedule",
    group: "schedule",
    label: "Auto-schedule child entities",
    help: "When the scheduled start of a project or milestone changes, the schedules of its milestones and tasks move with it.",
    limits: ["Milestones and tasks moved this way send no notifications."],
  },
  { key: "aggregateEffort", group: "schedule", label: "Aggregate estimated effort", help: "A project's or milestone's estimated hours are added up from its tasks." },
  { key: "restrictCompleted", group: "closure", label: "Restrict operations on a completed entity", help: "Nothing but the status changes on an item that is complete, or whose project or milestone is." },
  {
    key: "autoClose",
    group: "closure",
    label: "Auto-close child entities",
    help: "Closing a project or milestone also closes its open milestones and tasks.",
    limits: ["Milestones and tasks closed this way send no notifications.", "Their closure rules are not checked.", "Their own actual time is not worked out from their children."],
  },
  { key: "preventOpenClosure", group: "closure", label: "Prevent closure with open child entities", help: "A project or milestone cannot close while any of its milestones or tasks is open." },
  { key: "actualTimeFromChildren", group: "closure", label: "Calculate actual time from child entities", help: "When a project or milestone closes, its actual start, end and hours come from its milestones and tasks." },
  { key: "actualCostOnClosure", group: "closure", label: "Calculate actual cost on closure", help: "When a project closes, its actual cost becomes the tasks' additional cost plus the cost of the time logged." },
  { key: "clearActualEndOnReopen", group: "closure", label: "Clear actual end time on re-open", help: "Reopening a project, milestone or task clears its actual end." },
] as const;

export type RuleKey = (typeof PROJECT_RULES)[number]["key"];
export type ProjectRules = Record<RuleKey, boolean>;
export const RULE_KEYS = PROJECT_RULES.map((r) => r.key) as RuleKey[];

/** Rules that cannot both be on: turning one on turns the other off. */
export const EXCLUSIVE: Partial<Record<RuleKey, RuleKey>> = { autoClose: "preventOpenClosure", preventOpenClosure: "autoClose" };

const RulesSchema = z.object(Object.fromEntries(RULE_KEYS.map((k) => [k, z.boolean().catch(false).default(false)])) as Record<RuleKey, z.ZodDefault<z.ZodCatch<z.ZodBoolean>>>);

/** The rules stored on a project (anything unknown or missing is off). Pure. */
export function readRules(json: unknown): ProjectRules {
  const r = RulesSchema.safeParse(json && typeof json === "object" ? json : {});
  return (r.success ? r.data : Object.fromEntries(RULE_KEYS.map((k) => [k, false]))) as ProjectRules;
}

export const ruleLabel = (key: RuleKey) => PROJECT_RULES.find((r) => r.key === key)!.label;

type StatusKind = { statusType: "PENDING" | "COMPLETED"; systemKey: string | null };
/** A completed status (Closed, Canceled or another completed one). Pure. */
export const complete = (s: StatusKind) => s.statusType === "COMPLETED";
/** A status that closes the item: completed, but not Canceled. Pure. */
export const closing = (s: StatusKind) => s.statusType === "COMPLETED" && s.systemKey !== "canceled";

/** Schedule dates are calendar days kept at UTC midnight; compared as days. */
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Why a milestone or task breaks strict project management, or null: it needs both its
 * scheduled dates, inside the project's schedule. Pure.
 */
export function scheduleProblem(project: { startDate: Date | null; endDate: Date | null }, child: { startDate: Date | null; dueDate: Date | null }) {
  if (!project.startDate || !project.endDate) return "The project needs a schedule start and end.";
  if (!child.startDate || !child.dueDate) return "Give it both a scheduled start and end.";
  if (dayOf(child.startDate) < dayOf(project.startDate) || dayOf(child.dueDate) > dayOf(project.endDate)) {
    return `Keep it within the project schedule (${dayOf(project.startDate)} to ${dayOf(project.endDate)}).`;
  }
  return null;
}

/**
 * The keys of `after` whose value differs from `before`, leaving out `skip`. Decimals compare by
 * value; dates to the precision their form posts back (task forms to the minute, milestone forms
 * to the day), so a form saved as it was shown changes nothing. Pure.
 */
export function changedFields(before: Record<string, unknown>, after: Record<string, unknown>, skip: string[] = [], dates: "minute" | "day" = "minute") {
  const comparable = (v: unknown) =>
    v instanceof Date ? (dates === "day" ? v.toISOString().slice(0, 10) : Math.floor(v.getTime() / 60_000)) : v != null && typeof v === "object" && "toNumber" in v ? Number(v) : (v ?? null);
  return Object.keys(after).filter((k) => !skip.includes(k) && after[k] !== undefined && comparable(before[k]) !== comparable(after[k]));
}

/** The actual end a completion records: now, or the actual start when that is later. Pure. */
export const endingAt = (now: Date, start: Date | null | undefined) => (start && start > now ? start : now);

/** A date moved by `ms` (null stays null). Pure. */
export const shifted = (d: Date | null, ms: number) => (d ? new Date(d.getTime() + ms) : null);

/** Estimated hours added up: null when none of the rows has an estimate. Pure. */
export function sumHours(rows: { estimatedHours: number | null }[]) {
  const given = rows.filter((r) => r.estimatedHours != null);
  return given.length ? given.reduce((s, r) => s + r.estimatedHours!, 0) : null;
}

/** The earliest actual start and latest actual end among the rows (null where none has one). Pure. */
export function actualSpan(rows: { actualStart: Date | null; actualEnd: Date | null }[]) {
  const starts = rows.map((r) => r.actualStart).filter((d): d is Date => Boolean(d));
  const ends = rows.map((r) => r.actualEnd).filter((d): d is Date => Boolean(d));
  return {
    start: starts.length ? new Date(Math.min(...starts.map((d) => d.getTime()))) : null,
    end: ends.length ? new Date(Math.max(...ends.map((d) => d.getTime()))) : null,
  };
}

/** How many of the project's milestones and tasks (or a milestone's tasks) break strict project management. */
export async function scheduleProblems(tx: Tx, projectId: string, project: { startDate: Date | null; endDate: Date | null }, milestoneId?: string) {
  const where = milestoneId ? { projectId, milestoneId, ...LIVE_TASK } : { projectId, ...LIVE_TASK };
  const [milestones, tasks] = await Promise.all([
    milestoneId ? Promise.resolve([]) : tx.projectMilestone.findMany({ where: { projectId, ...LIVE_MILESTONE }, select: { startDate: true, dueDate: true } }),
    tx.projectTask.findMany({ where, select: { startDate: true, dueDate: true } }),
  ]);
  return [...milestones, ...tasks].filter((c) => scheduleProblem(project, c)).length;
}

/**
 * Moves the schedules of the project's milestones and tasks (or a milestone's tasks) by `ms`. A
 * milestone moved with its project records it in its history, as `by` (Phase 329).
 */
export async function shiftChildren(tx: Tx, projectId: string, ms: number, milestoneId?: string, by: RuleActor = { id: null }) {
  if (!ms) return;
  if (!milestoneId) {
    for (const m of await tx.projectMilestone.findMany({ where: { projectId, ...LIVE_MILESTONE }, select: { id: true, startDate: true, dueDate: true } })) {
      if (!m.startDate && !m.dueDate) continue;
      const moved = { startDate: shifted(m.startDate, ms), dueDate: shifted(m.dueDate, ms) };
      await tx.projectMilestone.update({ where: { id: m.id }, data: moved });
      await recordMilestoneChange(tx, m.id, by, m, moved, MOVED_WITH_PROJECT);
    }
  }
  for (const t of await tx.projectTask.findMany({ where: milestoneId ? { projectId, milestoneId, ...LIVE_TASK } : { projectId, ...LIVE_TASK }, select: { id: true, startDate: true, dueDate: true } })) {
    if (t.startDate || t.dueDate) await tx.projectTask.update({ where: { id: t.id }, data: { startDate: shifted(t.startDate, ms), dueDate: shifted(t.dueDate, ms) } });
  }
}

/** Aggregate estimated effort: each milestone takes the sum of its tasks, the project the sum of all its tasks. */
export async function recomputeEffort(tx: Tx, projectId: string) {
  const [tasks, milestones] = await Promise.all([
    tx.projectTask.findMany({ where: { projectId, ...LIVE_TASK }, select: { milestoneId: true, estimatedHours: true } }),
    tx.projectMilestone.findMany({ where: { projectId, ...LIVE_MILESTONE }, select: { id: true, estimatedHours: true } }),
  ]);
  for (const m of milestones) {
    const hours = sumHours(tasks.filter((t) => t.milestoneId === m.id));
    if (hours !== m.estimatedHours) await tx.projectMilestone.update({ where: { id: m.id }, data: { estimatedHours: hours } });
  }
  await tx.project.update({ where: { id: projectId }, data: { estimatedHours: sumHours(tasks) } });
}

/** The status a milestone closes to: the built-in Closed while active, else the first active closing one. */
export async function closedStatusId(tx: Tx) {
  const rows = await tx.projectStatus.findMany({ where: { isActive: true, statusType: "COMPLETED" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, systemKey: true, statusType: true } });
  return (rows.find((r) => r.systemKey === "closed") ?? rows.find(closing))?.id ?? null;
}

/** Open milestones and tasks under a project (or a milestone's open tasks). Canceled ones count as done. */
export async function openChildren(tx: Tx, projectId: string, milestoneId?: string) {
  const [milestones, tasks] = await Promise.all([
    milestoneId ? 0 : tx.projectMilestone.count({ where: { projectId, done: false, ...LIVE_MILESTONE } }),
    tx.projectTask.count({ where: { projectId, ...(milestoneId ? { milestoneId } : {}), ...LIVE_TASK, status: { not: "COMPLETED" } } }),
  ]);
  return milestones + tasks;
}

/**
 * Auto-close: the open milestones of a project take the closed status and the open tasks
 * (of the project, or of a milestone) are completed, each with `now` as its actual end where
 * it had none. Written directly: no notices, no closure rules. Phase 329: each milestone closed
 * with its project records it in its history, as `by`.
 */
export async function closeChildren(tx: Tx, projectId: string, now: Date, milestoneId?: string, by: RuleActor = { id: null }) {
  // An actual start later than now ends the item at its start, so the end never comes first.
  if (!milestoneId) {
    const statusId = await closedStatusId(tx);
    if (statusId) {
      const open = await tx.projectMilestone.findMany({ where: { projectId, done: false, ...LIVE_MILESTONE }, select: { id: true, statusId: true, actualStart: true, actualEnd: true } });
      await tx.$executeRaw`UPDATE "ProjectMilestone" SET "actualEnd" = GREATEST(${now}, COALESCE("actualStart", ${now})) WHERE "projectId" = ${projectId} AND NOT "done" AND "actualEnd" IS NULL AND "deletedAt" IS NULL`;
      await tx.projectMilestone.updateMany({ where: { projectId, done: false, ...LIVE_MILESTONE }, data: { statusId, done: true } });
      for (const m of open) {
        const actualEnd = m.actualEnd ?? new Date(Math.max(now.getTime(), (m.actualStart ?? now).getTime()));
        await recordMilestoneChange(tx, m.id, by, m, { statusId, actualEnd }, CLOSED_WITH_PROJECT);
      }
    }
  }
  const open = { projectId, ...(milestoneId ? { milestoneId } : {}), ...LIVE_TASK, status: { not: "COMPLETED" as const } };
  const ids = (await tx.projectTask.findMany({ where: { ...open, actualEnd: null }, select: { id: true } })).map((t) => t.id);
  if (ids.length) await tx.$executeRaw`UPDATE "ProjectTask" SET "actualEnd" = GREATEST(${now}, COALESCE("actualStart", ${now})) WHERE "id" = ANY(${ids})`;
  await tx.projectTask.updateMany({ where: open, data: { status: "COMPLETED", percent: 100 } });
}

/**
 * Actual time from the children: the earliest actual start and latest actual end of the
 * project's milestones and tasks (or a milestone's tasks), and the minutes logged on them.
 */
export async function childActuals(tx: Tx, projectId: string, milestoneId?: string) {
  const [milestones, tasks] = await Promise.all([
    milestoneId ? Promise.resolve([]) : tx.projectMilestone.findMany({ where: { projectId, ...LIVE_MILESTONE }, select: { actualStart: true, actualEnd: true } }),
    tx.projectTask.findMany({ where: { projectId, ...(milestoneId ? { milestoneId } : {}), ...LIVE_TASK }, select: { id: true, actualStart: true, actualEnd: true } }),
  ]);
  const logged = tasks.length ? await tx.timeEntry.aggregate({ where: { projectTaskId: { in: tasks.map((t) => t.id) } }, _sum: { minutes: true } }) : null;
  return { ...actualSpan([...milestones, ...tasks]), minutes: logged?._sum.minutes ?? 0 };
}

/** Actual cost on closure: the tasks' additional cost and the cost of the time logged on the project. */
export async function closingCost(tx: Tx, projectId: string) {
  const [tasks, logged] = await Promise.all([
    tx.projectTask.aggregate({ where: { projectId, ...LIVE_TASK }, _sum: { additionalCost: true } }),
    tx.timeEntry.aggregate({ where: { projectId }, _sum: { cost: true } }),
  ]);
  return Number(tasks._sum.additionalCost ?? 0) + Number(logged._sum.cost ?? 0);
}
