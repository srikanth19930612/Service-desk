// Projects with members, milestones and tasks. Notes and time entries use the shared work
// tables. Projects have no site or group: anything narrower than ALL means "a member".
import { applyRecordFields } from "@/lib/record-fields";
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { scopeFor } from "@/lib/permissions";
import { diffFields } from "@/lib/requests/history";
import type { ScopedUser } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { planDates, projectTemplateDefaults, templateMilestones, templateTasks } from "./templates";
import { completeMessage, missingToComplete, TaskFieldsSchema } from "@/lib/tasks/fields";

type Tx = Prisma.TransactionClient;
export type Actor = { id: string; name: string; type: "user" };

export class ProjectError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export function projectWhereFor(user: ScopedUser, action: string): Prisma.ProjectWhereInput | null {
  const scope = scopeFor(user.grants, "projects", action);
  if (!scope) return null;
  if (scope === "ALL") return { isDeleted: false };
  // Stakeholders can see a project but not change it.
  const member = action === "view" ? { userId: user.id } : { userId: user.id, role: { in: ["MANAGER", "MEMBER"] as ("MANAGER" | "MEMBER")[] } };
  return { isDeleted: false, OR: [{ ownerId: user.id }, { createdById: user.id }, { members: { some: member } }] };
}

/** Changing the manager or the members: the project manager, or someone with projects edit at ALL. */
export async function canManagePeople(user: ScopedUser, projectId: string) {
  if (scopeFor(user.grants, "projects", "edit") === "ALL") return true;
  const p = await db.project.findUnique({ where: { id: projectId }, select: { ownerId: true } });
  return p?.ownerId === user.id;
}

export const PROJECT_STATUS_LABEL = {
  PLANNED: { label: "Planned", color: "#2563eb" },
  ACTIVE: { label: "Active", color: "#16a34a" },
  ON_HOLD: { label: "On hold", color: "#d97706" },
  COMPLETED: { label: "Completed", color: "#475569" },
  CANCELLED: { label: "Cancelled", color: "#94a3b8" },
} as const;

const optDate = z.coerce.date().nullish();
export const ProjectSchema = z
  .object({
    title: z.string().trim().min(1, { error: "Enter a title." }).max(200),
    description: z.string().trim().max(20_000).nullish(),
    status: z.enum(["PLANNED", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"]).default("PLANNED"),
    typeId: z.string().min(1).nullish(),
    ownerId: z.string().min(1).nullish(),
    startDate: optDate,
    endDate: optDate,
    estimatedHours: z.coerce.number().int().min(0).max(1_000_000).nullish(),
    code: z.string().trim().max(60).nullish(),
    priorityId: z.string().min(1).nullish(),
    requesterId: z.string().min(1).nullish(),
    departmentId: z.string().min(1).nullish(),
    siteId: z.string().min(1).nullish(),
    estimatedCost: z.coerce.number().min(0).max(1_000_000_000_000).nullish(),
    /** The manager's own figure; the task-based progress is shown beside it. */
    percentComplete: z.coerce.number().int().min(0).max(100).nullish(),
    projectedEnd: optDate,
  })
  .refine((p) => !p.startDate || !p.endDate || p.endDate >= p.startDate, { path: ["endDate"], error: "The end is before the start." });
export type ProjectInput = z.input<typeof ProjectSchema>;

export const TaskSchema = z
  .object({
    title: z.string().trim().min(1, { error: "Enter a title." }).max(200),
    description: z.string().trim().max(5000).nullish(),
    milestoneId: z.string().min(1).nullish(),
    ownerId: z.string().min(1).nullish(),
    startDate: optDate,
    dueDate: optDate,
    percent: z.coerce.number().int().min(0).max(100).default(0),
    estimatedHours: z.coerce.number().int().min(0).max(100_000).nullish(),
    // The task fields every kind of task shares (start / due / percent / estimate above stand in for the rest).
    ...TaskFieldsSchema.pick({ priorityId: true, taskTypeId: true, groupId: true, actualStart: true, actualEnd: true, additionalCost: true, notifyBeforeMinutes: true }).shape,
  })
  .refine((t) => !t.startDate || !t.dueDate || t.dueDate >= t.startDate, { path: ["dueDate"], error: "Due before it starts." })
  .refine((t) => !t.actualStart || !t.actualEnd || t.actualEnd >= t.actualStart, { path: ["actualEnd"], error: "The actual end is before the start." });
export type TaskInput = z.input<typeof TaskSchema>;

const TRACKED: Record<string, { label: string; ref?: string }> = {
  title: { label: "Title" },
  description: { label: "Description" },
  status: { label: "Status" },
  ownerId: { label: "Project manager", ref: "user" },
  startDate: { label: "Starts" },
  endDate: { label: "Ends" },
  estimatedHours: { label: "Estimated hours" },
  code: { label: "Project code" },
  priorityId: { label: "Priority", ref: "priority" },
  requesterId: { label: "Requester", ref: "user" },
  departmentId: { label: "Department", ref: "department" },
  siteId: { label: "Site", ref: "site" },
  estimatedCost: { label: "Estimated cost" },
  percentComplete: { label: "% completed" },
  projectedEnd: { label: "Projected end" },
};

/** Hours and cost logged on the project's time entries: the reference's "actual hours" and "actual cost". */
export async function projectActuals(projectId: string) {
  const agg = await db.timeEntry.aggregate({ where: { projectId }, _sum: { minutes: true, cost: true } });
  return { hours: Math.round(((agg._sum.minutes ?? 0) / 60) * 100) / 100, cost: Number(agg._sum.cost ?? 0) };
}

/** Actual start is set the first time a project is active; actual end when it is completed. Pure. */
export function actualDates(before: { status: string; actualStart: Date | null; actualEnd: Date | null } | null, status: string, now: Date) {
  const started = status === "ACTIVE" || status === "ON_HOLD" || status === "COMPLETED";
  return {
    actualStart: before?.actualStart ?? (started ? now : null),
    actualEnd: status === "COMPLETED" ? (before?.status === "COMPLETED" ? (before.actualEnd ?? now) : now) : null,
  };
}

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new ProjectError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

async function audit(tx: Tx | typeof db, id: string, actor: Actor, action: string, changes?: object) {
  await tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action, entityType: "Project", entityId: id, changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined } });
}

export async function projectRef(number: number) {
  return `${(await getSetting("operations")).projectPrefix}${number}`;
}

export async function saveProject(id: string | null, input: ProjectInput, actor: Actor, options: { templateId?: string; custom?: Record<string, unknown> } = {}) {
  const template = !id && options.templateId ? await db.projectTemplate.findFirst({ where: { id: options.templateId, isActive: true } }) : null;
  if (!id && options.templateId && !template) throw new ProjectError("That project template is no longer available.");
  // Template values fill what the form left empty.
  const filled: Record<string, unknown> = { ...input };
  for (const [k, v] of Object.entries(template ? projectTemplateDefaults(template.defaults) : {})) if (filled[k] === undefined || filled[k] === null || filled[k] === "") filled[k] = v;
  const data = parse(ProjectSchema, filled);
  return db.$transaction(async (tx) => {
    if (!id) {
      const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('project_number_seq')`;
      const ownerId = data.ownerId ?? actor.id;
      const cf = await applyRecordFields(tx, "PROJECT", options.custom, {});
      if (cf?.errors) throw new ProjectError("Check the highlighted fields.", cf.errors);
      const p = await tx.project.create({
        data: { ...data, ...actualDates(null, data.status, new Date()), customFields: cf?.values ?? {}, ownerId, templateId: template?.id ?? null, number: Number(nextval), createdById: actor.id, members: { create: { userId: ownerId, role: "MANAGER" } } },
      });
      await audit(tx, p.id, actor, "project.created", template ? { detail: `From template "${template.name}".` } : undefined);
      if (template) {
        // Milestones first, so tasks can point at them by title.
        const plan = planDates(data.startDate ?? null, templateMilestones(template.milestones), templateTasks(template.tasks));
        const ids = new Map<string, string>();
        for (const [i, m] of plan.milestones.entries()) {
          const row = await tx.projectMilestone.create({ data: { projectId: p.id, title: m.title, dueDate: m.dueDate, sortOrder: i } });
          ids.set(m.title, row.id);
        }
        if (plan.tasks.length) {
          await tx.projectTask.createMany({
            data: plan.tasks.map((t, i) => ({
              projectId: p.id,
              title: t.title,
              milestoneId: t.milestone ? (ids.get(t.milestone) ?? null) : null,
              startDate: t.startDate,
              dueDate: t.dueDate,
              estimatedHours: t.estimatedHours,
              sortOrder: i,
            })),
          });
        }
      }
      return p;
    }
    const current = await tx.project.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new ProjectError("That project no longer exists.");
    const changes = await diffFields(tx, TRACKED, current, data);
    const cf = await applyRecordFields(tx, "PROJECT", options.custom, current.customFields);
    if (cf?.errors) throw new ProjectError("Check the highlighted fields.", cf.errors);
    if (cf) changes.push(...cf.changes);
    const p = await tx.project.update({ where: { id }, data: { ...data, ...actualDates(current, data.status, new Date()), ...(cf?.changes.length ? { customFields: cf.values } : {}) } });
    if (data.ownerId) await tx.projectMember.upsert({ where: { projectId_userId: { projectId: id, userId: data.ownerId } }, update: { role: "MANAGER" }, create: { projectId: id, userId: data.ownerId, role: "MANAGER" } });
    if (changes.length) await audit(tx, id, actor, "project.updated", { changes });
    if (data.status !== current.status) {
      // Members and stakeholders hear about a status change (not the person who made it).
      const members = await tx.projectMember.findMany({ where: { projectId: id, NOT: { userId: actor.id } }, include: { user: { select: { email: true, isActive: true } } } });
      await notifyEvent(
        tx,
        "project.status.members",
        { "project.ref": await projectRef(current.number), "project.title": p.title, "project.status": PROJECT_STATUS_LABEL[data.status].label, "actor.name": actor.name },
        members.filter((m) => m.user.isActive).map((m) => m.user.email),
        { entityType: "Project", entityId: id, link: { label: "Open the project", url: `${appUrl()}/projects/${id}` } },
      );
    }
    return p;
  });
}

export async function setMember(projectId: string, userId: string, role: "MANAGER" | "MEMBER" | "STAKEHOLDER" | null, actor: Actor) {
  await db.$transaction(async (tx) => {
    const p = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { ownerId: true } });
    const user = await tx.user.findUnique({ where: { id: userId }, select: { name: true, email: true, isActive: true } });
    if (!user?.isActive) throw new ProjectError("Choose an active person.");
    if (!role) {
      if (p.ownerId === userId) throw new ProjectError("The project manager stays a member. Change the manager first.");
      await tx.projectMember.deleteMany({ where: { projectId, userId } });
      await audit(tx, projectId, actor, "project.member_removed", { detail: user.name });
    } else {
      const existing = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } }, select: { role: true } });
      await tx.projectMember.upsert({ where: { projectId_userId: { projectId, userId } }, update: { role }, create: { projectId, userId, role } });
      await audit(tx, projectId, actor, "project.member_set", { detail: `${user.name} (${role.toLowerCase()})` });
      if (!existing && userId !== actor.id) {
        const proj = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { number: true, title: true } });
        await notifyEvent(
          tx,
          "project.member.added",
          { "project.ref": await projectRef(proj.number), "project.title": proj.title, "project.role": role.toLowerCase(), "user.name": user.name, "actor.name": actor.name },
          [user.email],
          { entityType: "Project", entityId: projectId, link: { label: "Open the project", url: `${appUrl()}/projects/${projectId}` } },
        );
      }
    }
  });
}

export async function addMilestone(projectId: string, title: string, dueDate: Date | null, actor: Actor) {
  const t = title.trim();
  if (!t) throw new ProjectError("Enter a title.", { title: ["Enter a title."] });
  await db.$transaction(async (tx) => {
    const n = await tx.projectMilestone.count({ where: { projectId } });
    await tx.projectMilestone.create({ data: { projectId, title: t.slice(0, 200), dueDate, sortOrder: n } });
    await audit(tx, projectId, actor, "project.milestone_added", { detail: t });
  });
}

export async function toggleMilestone(projectId: string, milestoneId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const m = await tx.projectMilestone.findFirst({ where: { id: milestoneId, projectId } });
    if (!m) throw new ProjectError("That milestone no longer exists.");
    await tx.projectMilestone.update({ where: { id: m.id }, data: { done: !m.done } });
    await audit(tx, projectId, actor, m.done ? "project.milestone_reopened" : "project.milestone_done", { detail: m.title });
  });
}

export async function saveTask(projectId: string, taskId: string | null, input: TaskInput, actor: Actor) {
  const data = parse(TaskSchema, input);
  return db.$transaction(async (tx) => {
    if (data.milestoneId && !(await tx.projectMilestone.findFirst({ where: { id: data.milestoneId, projectId } }))) {
      throw new ProjectError("That milestone is not part of this project.");
    }
    const status = data.percent >= 100 ? "COMPLETED" : data.percent > 0 ? "IN_PROGRESS" : "OPEN";
    // A new owner (other than the person saving) is told.
    const notifyOwner = async (previousOwnerId: string | null) => {
      if (!data.ownerId || data.ownerId === actor.id || data.ownerId === previousOwnerId) return;
      const [owner, proj] = await Promise.all([
        tx.user.findUnique({ where: { id: data.ownerId }, select: { name: true, email: true, isActive: true } }),
        tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { number: true, title: true } }),
      ]);
      if (!owner?.isActive) return;
      await notifyEvent(
        tx,
        "project.task.assigned",
        { "project.ref": await projectRef(proj.number), "project.title": proj.title, "task.title": data.title, "user.name": owner.name, "actor.name": actor.name },
        [owner.email],
        { entityType: "Project", entityId: projectId, link: { label: "Open the project", url: `${appUrl()}/projects/${projectId}?tab=tasks` } },
      );
    };
    // Task closure rules: a person finishing a task must have filled the mandatory fields.
    const checkClosable = async (before: Record<string, unknown> | null) => {
      if (status !== "COMPLETED" || before?.status === "COMPLETED") return;
      const merged = { ...(before ?? {}), ...data };
      const missing = missingToComplete(
        { ...merged, scheduledStart: merged.startDate as Date | null, scheduledEnd: merged.dueDate as Date | null, estimatedMinutes: merged.estimatedHours ? Number(merged.estimatedHours) * 60 : null },
        (await getSetting("closureRules", tx)).task.requiredFields,
      );
      if (missing.length) throw new ProjectError(completeMessage(missing), { percent: [completeMessage(missing)] });
    };
    if (taskId) {
      const t = await tx.projectTask.findFirst({ where: { id: taskId, projectId } });
      if (!t) throw new ProjectError("That task no longer exists.");
      await checkClosable(t);
      await tx.projectTask.update({ where: { id: taskId }, data: { ...data, status } });
      await audit(tx, projectId, actor, "project.task_updated", { detail: `${data.title} (${data.percent}%)` });
      await notifyOwner(t.ownerId);
      return t;
    }
    await checkClosable(null);
    const n = await tx.projectTask.count({ where: { projectId } });
    const t = await tx.projectTask.create({ data: { ...data, status, projectId, sortOrder: n } });
    await audit(tx, projectId, actor, "project.task_added", { detail: data.title });
    await notifyOwner(null);
    return t;
  });
}

export async function deleteTask(projectId: string, taskId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const t = await tx.projectTask.findFirst({ where: { id: taskId, projectId } });
    if (!t) throw new ProjectError("That task no longer exists.");
    await tx.projectTask.delete({ where: { id: taskId } });
    await audit(tx, projectId, actor, "project.task_deleted", { detail: t.title });
  });
}

export async function trashProject(id: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    await tx.project.update({ where: { id }, data: { isDeleted: true } });
    await audit(tx, id, actor, "project.deleted");
  });
}

/** Overall progress: tasks weighted by estimate when given, else equally. Pure. */
export function projectProgress(tasks: { percent: number; estimatedHours: number | null }[]) {
  if (!tasks.length) return 0;
  const weight = (t: { estimatedHours: number | null }) => (t.estimatedHours && t.estimatedHours > 0 ? t.estimatedHours : 1);
  const total = tasks.reduce((s, t) => s + weight(t), 0);
  return Math.round(tasks.reduce((s, t) => s + weight(t) * t.percent, 0) / total);
}
