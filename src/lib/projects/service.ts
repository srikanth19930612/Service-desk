// Projects with members, milestones and tasks. Notes and time entries use the shared work
// tables. Projects have no site or group: anything narrower than ALL means "a member", and a
// member's project role (Setup > Project management > Project roles) decides what they may do.
import { applyRecordFields } from "@/lib/record-fields";
import { notifyTaskSaved, shapeOfProjectTask } from "@/lib/tasks/notices";
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { daysBefore, trashDays } from "@/lib/retention";
import { collidingLines, collisionMessage, type SeenOptions } from "@/lib/edit-collisions";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { scopeFor, type Scope } from "@/lib/permissions";
import { diffFields } from "@/lib/requests/history";
import type { ScopedUser } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { removeFiles } from "@/lib/storage";
import { dependencyMessage, openPredecessors } from "@/lib/tasks/dependency";
import { planDates, projectTemplateDefaults, templateMilestones, templateTasks } from "./templates";
import { LIVE_TASK } from "./trash";
import { completeMessage, missingToComplete, TaskFieldsSchema } from "@/lib/tasks/fields";
import { FULL_PERMISSIONS, mergePermissions, NO_PERMISSIONS, type Ops, type RolePermissions } from "./permissions";
import {
  changedFields,
  childActuals,
  closeChildren,
  closing,
  closingCost,
  complete,
  endingAt,
  EXCLUSIVE,
  openChildren,
  readRules,
  recomputeEffort,
  ruleLabel,
  scheduleProblem,
  scheduleProblems,
  shiftChildren,
  type RuleKey,
} from "./rules";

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

/**
 * Projects a person may view, edit or delete (the project itself, for lists and the record's
 * header). The module grant comes first; below ALL, the project manager and the creator count,
 * and a member counts when their role allows that operation on projects. A role that sees all
 * projects (`user.projectWide`) reaches every project for what it allows.
 */
export function projectWhereFor(user: ScopedUser, action: string): Prisma.ProjectWhereInput | null {
  const scope = scopeFor(user.grants, "projects", action);
  if (!scope) return null;
  if (scope === "ALL") return { isDeleted: false };
  const op = action === "view" ? "view" : action === "delete" ? "delete" : "edit";
  if (user.projectWide?.projects[op]) return { isDeleted: false };
  const role = op === "view" ? {} : { role: { permissions: { path: ["projects", op], equals: true } } };
  // An inactive member (Phase 185) is on the bench: their role counts for nothing.
  return { isDeleted: false, OR: [{ ownerId: user.id }, { createdById: user.id }, { members: { some: { userId: user.id, isActive: true, ...role } } }] };
}

/** What one person may do in one project. `limit` narrows the milestones and tasks they see. */
export type ProjectAccess = {
  projects: Ops;
  milestones: Ops;
  tasks: Ops;
  /** Change the manager and the members. */
  manageMembers: boolean;
  /** null: everything; "milestones": the milestones they own and their tasks; "tasks": the tasks they own. */
  limit: null | "milestones" | "tasks";
};

const copyPerms = (p: RolePermissions): RolePermissions => ({ projects: { ...p.projects }, milestones: { ...p.milestones }, tasks: { ...p.tasks } });

/** A person's module grants on projects, as projectAccess reads them (null: none). */
export type ProjectScopes = { view: Scope | null; edit: Scope | null; delete: Scope | null };
/** What one project says about one person: its manager, its creator, the role of their active membership. */
export type ProjectStanding = { owner: boolean; creator: boolean; role: { permissions: unknown; visibility: string } | null; wide: RolePermissions | null };

/**
 * Phase 365: a requester's membership read in the portal: a member's view, and nothing to change.
 * (Anything narrower than ALL means "a member"; no edit or delete grant strips every other right.)
 */
export const MEMBER_VIEW_ONLY: ProjectScopes = { view: "OWN", edit: null, delete: null };

/** A person's rights in a project, or null when they may not see it. */
export async function projectAccess(user: ScopedUser, projectId: string): Promise<ProjectAccess | null> {
  const viewScope = scopeFor(user.grants, "projects", "view");
  if (!viewScope) return null;
  const p = await db.project.findUnique({
    where: { id: projectId },
    select: { isDeleted: true, ownerId: true, createdById: true, members: { where: { userId: user.id, isActive: true }, select: { role: { select: { permissions: true, visibility: true } } } } },
  });
  if (!p || p.isDeleted) return null;
  return accessFrom(
    { view: viewScope, edit: scopeFor(user.grants, "projects", "edit"), delete: scopeFor(user.grants, "projects", "delete") },
    { owner: p.ownerId === user.id, creator: p.createdById === user.id, role: p.members[0]?.role ?? null, wide: user.projectWide ?? null },
  );
}

/**
 * The rule of projectAccess without its reads: what the module grants and the person's standing in
 * the project add up to. Pure. The console calls it through projectAccess; the portal (Phase 365,
 * lib/portal-projects.ts) calls it with MEMBER_VIEW_ONLY for a requester who is an active member.
 */
export function accessFrom(scopes: ProjectScopes, standing: ProjectStanding): ProjectAccess | null {
  const { view: viewScope, edit: editScope, delete: deleteScope } = scopes;
  if (!viewScope) return null;
  const { role, wide } = standing;
  const lead = standing.owner || standing.creator;
  if (!(viewScope === "ALL" || lead || role || wide?.projects.view)) return null;
  const perms = copyPerms(editScope === "ALL" || lead ? FULL_PERMISSIONS : role || wide ? mergePermissions([role?.permissions, wide].filter(Boolean)) : NO_PERMISSIONS);
  // Full control of projects in the role is what lets a member manage people, delete grant or not.
  const fullControl = perms.projects.full;
  for (const area of ["projects", "milestones", "tasks"] as const) {
    if (viewScope === "ALL") perms[area].view = true;
    // The module grants cap what a role may do.
    if (!editScope) perms[area] = { ...perms[area], full: false, add: false, edit: false, delete: false };
  }
  perms.projects.view = true;
  if (!deleteScope) perms.projects = { ...perms.projects, full: false, delete: false };
  const fullView = editScope === "ALL" || lead || viewScope === "ALL" || (!role && Boolean(wide));
  return {
    ...perms,
    manageMembers: Boolean(editScope) && (editScope === "ALL" || standing.owner || fullControl),
    limit: fullView ? null : role?.visibility === "MILESTONES" ? "milestones" : role?.visibility === "TASKS" ? "tasks" : null,
  };
}

/** Whether a milestone is in what the person sees of the project. */
export function seesMilestone(access: ProjectAccess, userId: string, m: { ownerId: string | null }) {
  return access.limit !== "milestones" || m.ownerId === userId;
}

/** Whether a task is in what the person sees of the project. */
export function seesTask(access: ProjectAccess, userId: string, t: { ownerId: string | null; milestone?: { ownerId: string | null } | null }) {
  if (access.limit === "tasks") return t.ownerId === userId;
  if (access.limit === "milestones") return t.ownerId === userId || t.milestone?.ownerId === userId;
  return true;
}

/** The status new projects start in: Open while it is active, else the first active pending status. */
export async function defaultProjectStatusId(tx: Tx | typeof db = db) {
  const open = await tx.projectStatus.findFirst({ where: { systemKey: "open", isActive: true }, select: { id: true } });
  if (open) return open.id;
  const first = await tx.projectStatus.findFirst({ where: { isActive: true, statusType: "PENDING" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true } });
  if (!first) throw new ProjectError("Set up an active pending project status first (Setup > Project management > Project statuses).");
  return first.id;
}

/** Status choices on the project form: the active ones, plus the project's own when it was switched off. */
export async function projectStatusOptions(currentId?: string | null) {
  const rows = await db.projectStatus.findMany({
    where: { OR: [{ isActive: true }, ...(currentId ? [{ id: currentId }] : [])] },
    orderBy: [{ statusType: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true },
  });
  return rows.map((r) => ({ value: r.id, label: r.name }));
}

/** Role choices for members: the active roles, plus `keep` (roles members already hold). */
export async function projectRoleOptions(keep: string[] = []) {
  const rows = await db.projectRole.findMany({ where: { OR: [{ isActive: true }, { id: { in: keep } }] }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } });
  return rows.map((r) => ({ value: r.id, label: r.name }));
}

/** The role the project manager holds as a member: the built-in Project manager role. */
export async function managerRoleId(tx: Tx) {
  const role = await tx.projectRole.findUnique({ where: { systemKey: "manager" }, select: { id: true } });
  if (!role) throw new ProjectError("The Project manager role is missing.");
  return role.id;
}

/** The project's member roles in a default order, for the Members tab and the default for new members. */
export async function defaultMemberRoleId(tx: Tx | typeof db = db) {
  const member = await tx.projectRole.findFirst({ where: { systemKey: "member", isActive: true }, select: { id: true } });
  return member?.id ?? (await tx.projectRole.findFirst({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true } }))?.id ?? null;
}

const optDate = z.coerce.date().nullish();
export const ProjectSchema = z
  .object({
    title: z.string().trim().min(1, { error: "Enter a title." }).max(200),
    description: z.string().trim().max(20_000).nullish(),
    /** A project status (Setup > Project management); left out: the default on create, unchanged on edit. */
    statusId: z.string().min(1).nullish(),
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
    ...TaskFieldsSchema.pick({ priorityId: true, taskTypeId: true, groupId: true, actualStart: true, actualEnd: true, additionalCost: true, notifyBeforeMinutes: true, notifyBeforeEndMinutes: true }).shape,
  })
  .refine((t) => !t.startDate || !t.dueDate || t.dueDate >= t.startDate, { path: ["dueDate"], error: "Due before it starts." })
  .refine((t) => !t.actualStart || !t.actualEnd || t.actualEnd >= t.actualStart, { path: ["actualEnd"], error: "The actual end is before the start." });
export type TaskInput = z.input<typeof TaskSchema>;

const TRACKED: Record<string, { label: string; ref?: string }> = {
  title: { label: "Title" },
  description: { label: "Description" },
  statusId: { label: "Status", ref: "projectStatus" },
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

type StatusKind = { systemKey: string | null; statusType: "PENDING" | "COMPLETED" };
/** A status that finishes the project with an actual end: completed, but not Canceled. */
const finishes = (s: StatusKind) => s.statusType === "COMPLETED" && s.systemKey !== "canceled";

/**
 * Actual start is set the first time the project leaves Open (Canceled does not start it);
 * actual end when it reaches a completed status other than Canceled. Going back to another
 * status keeps the actual end, unless the project's "Clear actual end time on re-open" is on
 * (`clearOnReopen`). Pure.
 */
export function actualDates(before: { status: StatusKind; actualStart: Date | null; actualEnd: Date | null } | null, status: StatusKind, now: Date, clearOnReopen = false) {
  const started = status.systemKey !== "open" && status.systemKey !== "canceled";
  return {
    actualStart: before?.actualStart ?? (started ? now : null),
    actualEnd: finishes(status) ? (before && finishes(before.status) ? (before.actualEnd ?? now) : now) : clearOnReopen ? null : (before?.actualEnd ?? null),
  };
}

/** A status picked on the form: it must exist and be active, unless the project already has it. */
async function pickStatus(tx: Tx, statusId: string, currentId?: string) {
  const s = await tx.projectStatus.findUnique({ where: { id: statusId }, select: { id: true, name: true, systemKey: true, statusType: true, isActive: true } });
  if (!s || (!s.isActive && s.id !== currentId)) throw new ProjectError("Check the highlighted fields.", { statusId: ["Choose an active status."] });
  return s;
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

/**
 * Phase 186: what a project template adds to a new project: its members in their project roles,
 * then its milestones and tasks (dated from the start, owned by the member each names, waiting on
 * the tasks each names). The manager keeps the manager role; a person switched off since is left
 * out, and a role switched off since gives way to the default member role. A task's owner who is
 * not a member of the new project is left out. Rows are written directly: the rules are copied as
 * they are, Strict included, as the reference does. Aggregate effort is worked out at the end.
 */
async function applyTemplate(
  tx: Tx,
  projectId: string,
  template: { id: string; milestones: Prisma.JsonValue; tasks: Prisma.JsonValue; settings: Prisma.JsonValue },
  start: Date | null,
  ownerId: string,
  actor: Actor,
) {
  const members = await tx.projectTemplateMember.findMany({
    where: { templateId: template.id },
    orderBy: { user: { name: "asc" } },
    select: { userId: true, user: { select: { name: true, email: true, isActive: true } }, role: { select: { id: true, name: true, isActive: true } } },
  });
  const fallbackId = members.some((m) => !m.role.isActive) ? await defaultMemberRoleId(tx) : null;
  const fallback = fallbackId ? await tx.projectRole.findUnique({ where: { id: fallbackId }, select: { id: true, name: true } }) : null;
  const memberIds = new Set([ownerId]);
  for (const m of members) {
    if (m.userId === ownerId || !m.user.isActive) continue;
    const role = m.role.isActive ? m.role : fallback;
    if (!role) continue;
    await tx.projectMember.create({ data: { projectId, userId: m.userId, roleId: role.id } });
    memberIds.add(m.userId);
    await audit(tx, projectId, actor, "project.member_set", { detail: `${m.user.name} (${role.name})` });
    if (m.userId !== actor.id) await memberAddedNotice(tx, projectId, m.user, role.name, actor);
  }
  // Milestones first, so tasks can point at them by title.
  const plan = planDates(start, templateMilestones(template.milestones), templateTasks(template.tasks));
  const ids = new Map<string, string>();
  for (const [i, m] of plan.milestones.entries()) {
    const row = await tx.projectMilestone.create({ data: { projectId, title: m.title, dueDate: m.dueDate, sortOrder: i, createdById: actor.id } });
    ids.set(m.title, row.id);
  }
  if (plan.tasks.length) {
    const rows = await tx.projectTask.createManyAndReturn({
      data: plan.tasks.map((t, i) => ({
        projectId,
        title: t.title,
        milestoneId: t.milestone ? (ids.get(t.milestone) ?? null) : null,
        ownerId: t.owner && memberIds.has(t.owner) ? t.owner : null,
        startDate: t.startDate,
        dueDate: t.dueDate,
        estimatedHours: t.estimatedHours,
        sortOrder: i,
      })),
      select: { id: true, sortOrder: true },
    });
    // The template refers to its tasks by position: each new task has its position as sortOrder.
    const taskAt = new Map(rows.map((r) => [r.sortOrder, r.id]));
    const links = plan.tasks.flatMap((t, i) => t.after.flatMap((j) => (taskAt.has(i) && taskAt.has(j) ? [{ taskId: taskAt.get(i)!, dependsOnId: taskAt.get(j)! }] : [])));
    if (links.length) await tx.projectTaskLink.createMany({ data: links, skipDuplicates: true });
  }
  if (readRules(template.settings).aggregateEffort) await recomputeEffort(tx, projectId);
}

/** Tells someone they were added to a project (the Members tab's form, or a project template). */
async function memberAddedNotice(tx: Tx, projectId: string, user: { name: string; email: string }, roleName: string, actor: Actor) {
  const proj = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { number: true, title: true } });
  await notifyEvent(
    tx,
    "project.member.added",
    { "project.ref": await projectRef(proj.number), "project.title": proj.title, "project.role": roleName, "user.name": user.name, "actor.name": actor.name },
    [user.email],
    { entityType: "Project", entityId: projectId, link: { label: "Open the project", url: `${appUrl()}/projects/${projectId}` } },
  );
}

export async function saveProject(id: string | null, input: ProjectInput, actor: Actor, options: { templateId?: string; custom?: Record<string, unknown> } & SeenOptions = {}) {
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
      const status = await pickStatus(tx, data.statusId ?? (await defaultProjectStatusId(tx)));
      const p = await tx.project.create({
        data: {
          ...data,
          statusId: status.id,
          ...actualDates(null, status, new Date()),
          customFields: cf?.values ?? {},
          ownerId,
          templateId: template?.id ?? null,
          // Phase 186: the template's rules, as they are (the reference copies Strict too).
          ...(template ? { settings: readRules(template.settings) } : {}),
          number: Number(nextval),
          createdById: actor.id,
          members: { create: { userId: ownerId, roleId: await managerRoleId(tx) } },
        },
      });
      await audit(tx, p.id, actor, "project.created", template ? { detail: `From template "${template.name}".` } : undefined);
      await notifyOwners(tx, p, null, actor);
      if (template) await applyTemplate(tx, p.id, template, data.startDate ?? null, ownerId, actor);
      return p;
    }
    const current = await tx.project.findUnique({ where: { id }, include: { status: { select: { systemKey: true, statusType: true } } } });
    if (!current || current.isDeleted) throw new ProjectError("That project no longer exists.");
    const rules = readRules(current.settings);
    const status = await pickStatus(tx, data.statusId ?? current.statusId, current.statusId);
    // Estimated hours added up from the tasks are not typed in.
    if (rules.aggregateEffort) data.estimatedHours = current.estimatedHours;
    const changes = await diffFields(tx, TRACKED, current, { ...data, statusId: status.id });
    const cf = await applyRecordFields(tx, "PROJECT", options.custom, current.customFields);
    if (cf?.errors) throw new ProjectError("Check the highlighted fields.", cf.errors);
    if (cf) changes.push(...cf.changes);
    // Phase 275: everything here came from the page (summed effort is kept as it is); any of it
    // replacing a change made after the page was drawn is refused, before anything is written.
    if (options.unseenSince) {
      const lines = await collidingLines(tx, "Project", id, options.unseenSince, changes, options.zone);
      if (lines) throw new ProjectError(collisionMessage("project"), { overwrite: lines });
    }
    const others = changes.filter((c) => c.field !== "statusId");
    if (rules.restrictCompleted && complete(current.status) && others.length) {
      throw new ProjectError(`This project is complete: only its status can change, not ${others.map((c) => c.label).join(", ")}.`);
    }
    const now = new Date();
    const closesNow = closing(status) && !closing(current.status);
    if (closesNow && rules.preventOpenClosure) {
      const open = await openChildren(tx, id);
      if (open) throw new ProjectError(`Close the project's open milestones and tasks first (${open} open).`, { statusId: [`${open} open milestones or tasks.`] });
    }
    const startDate = data.startDate === undefined ? current.startDate : data.startDate;
    const endDate = data.endDate === undefined ? current.endDate : data.endDate;
    // Auto-schedule: a new start moves the milestones and tasks by as much.
    // Phase 329: each milestone moved says so in its history, as the person who moved the project.
    if (rules.autoSchedule && current.startDate && startDate) await shiftChildren(tx, id, startDate.getTime() - current.startDate.getTime(), undefined, actor);
    if (rules.strict) {
      if (!startDate || !endDate) throw new ProjectError("Strict project management needs a schedule start and end.", { startDate: ["Give the schedule start and end."] });
      const outside = await scheduleProblems(tx, id, { startDate, endDate });
      if (outside) throw new ProjectError(`${outsideCount(outside)} outside this schedule.`, { startDate: [`${outsideCount(outside)} outside this schedule.`] });
    }
    if (closesNow && rules.autoClose) await closeChildren(tx, id, now, undefined, actor);
    const actual = actualDates(current, status, now, rules.clearActualEndOnReopen);
    if (closesNow && rules.actualTimeFromChildren) {
      const span = await childActuals(tx, id);
      if (span.start) actual.actualStart = span.start;
      if (span.end) actual.actualEnd = span.end;
    }
    const cost = closesNow && rules.actualCostOnClosure ? { actualCost: await closingCost(tx, id) } : {};
    const p = await tx.project.update({ where: { id }, data: { ...data, statusId: status.id, ...actual, ...cost, ...(cf?.changes.length ? { customFields: cf.values } : {}) } });
    if (data.ownerId) {
      const roleId = await managerRoleId(tx);
      // The manager is always an active member (Phase 185).
      await tx.projectMember.upsert({ where: { projectId_userId: { projectId: id, userId: data.ownerId } }, update: { roleId, isActive: true }, create: { projectId: id, userId: data.ownerId, roleId } });
    }
    if (changes.length) await audit(tx, id, actor, "project.updated", { changes });
    if (p.ownerId !== current.ownerId) await notifyOwners(tx, p, current.ownerId, actor);
    if (status.id !== current.statusId && (status.systemKey === "closed" || status.systemKey === "canceled")) await notifyInitiatingChange(tx, p, status.name, actor);
    if (status.id !== current.statusId) {
      // Members and stakeholders hear about a status change (not the person who made it, nor members on the bench).
      const members = await tx.projectMember.findMany({ where: { projectId: id, isActive: true, NOT: { userId: actor.id } }, include: { user: { select: { email: true, isActive: true } } } });
      await notifyEvent(
        tx,
        "project.status.members",
        { "project.ref": await projectRef(current.number), "project.title": p.title, "project.status": status.name, "actor.name": actor.name },
        members.filter((m) => m.user.isActive).map((m) => m.user.email),
        { entityType: "Project", entityId: id, link: { label: "Open the project", url: `${appUrl()}/projects/${id}` } },
      );
    }
    return p;
  });
}

const projectLink = (id: string) => ({ label: "Open the project", url: `${appUrl()}/projects/${id}` });
const outsideCount = (n: number) => (n === 1 ? "1 milestone or task would be" : `${n} milestones or tasks would be`);

/**
 * Turns one of the project's own rules on or off (its Settings tab). Strict project management
 * is refused while a milestone or task lies outside the schedule or misses a scheduled date;
 * auto-close and "prevent closure" turn each other off; added-up effort is worked out at once.
 */
export async function saveProjectRule(projectId: string, key: RuleKey, on: boolean, actor: Actor) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR UPDATE`;
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { settings: true, isDeleted: true, startDate: true, endDate: true } });
    if (!p || p.isDeleted) throw new ProjectError("That project no longer exists.");
    const rules = readRules(p.settings);
    if (rules[key] === on) return rules;
    if (on && key === "strict") {
      if (!p.startDate || !p.endDate) throw new ProjectError("Give the project a schedule start and end first.");
      const n = await scheduleProblems(tx, projectId, p);
      if (n) throw new ProjectError(`${n === 1 ? "1 milestone or task is" : `${n} milestones or tasks are`} outside the project schedule or without a scheduled start and end. Fix them first.`);
    }
    const next = { ...rules, [key]: on };
    const other = on ? EXCLUSIVE[key] : undefined;
    const turnedOff = other && next[other] ? other : null;
    if (turnedOff) next[turnedOff] = false;
    await tx.project.update({ where: { id: projectId }, data: { settings: next } });
    if (on && key === "aggregateEffort") await recomputeEffort(tx, projectId);
    await audit(tx, projectId, actor, "project.settings", { detail: `${on ? "Turned on" : "Turned off"}: ${ruleLabel(key)}${turnedOff ? `. Turned off: ${ruleLabel(turnedOff)}` : ""}` });
    return next;
  });
}

/**
 * The project rules for a new owner: they hear the project is theirs, and the owner it was taken
 * from hears who has it now. Nobody hears of their own change.
 */
async function notifyOwners(tx: Tx, p: { id: string; number: number; title: string; ownerId: string | null }, previousOwnerId: string | null, actor: Actor) {
  if (!p.ownerId) return;
  const people = new Map((await tx.user.findMany({ where: { id: { in: [p.ownerId, previousOwnerId].filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true, email: true, isActive: true } })).map((u) => [u.id, u]));
  const values = { "project.ref": await projectRef(p.number), "project.title": p.title, "owner.name": people.get(p.ownerId)?.name ?? "", "actor.name": actor.name };
  for (const [event, userId] of [
    ["project.assigned", p.ownerId],
    ["project.reassigned", previousOwnerId],
  ] as const) {
    const u = userId && userId !== actor.id ? people.get(userId) : null;
    if (u?.isActive) await notifyEvent(tx, event, { ...values, "user.name": u.name }, [u.email], { entityType: "Project", entityId: p.id, link: projectLink(p.id) });
  }
}

/** A project started by a change is closed or canceled: that change's owner hears of it. */
async function notifyInitiatingChange(tx: Tx, p: { id: string; number: number; title: string }, statusName: string, actor: Actor) {
  const link = await tx.projectChange.findFirst({
    where: { projectId: p.id, kind: "INITIATED" },
    select: { change: { select: { number: true, title: true, owner: { select: { id: true, name: true, email: true, isActive: true } } } } },
  });
  const owner = link?.change.owner;
  if (!link || !owner?.isActive || owner.id === actor.id) return;
  await notifyEvent(
    tx,
    "project.closed.changeOwner",
    {
      "project.ref": await projectRef(p.number),
      "project.title": p.title,
      "project.status": statusName,
      "change.ref": `${(await getSetting("itsm")).changePrefix}${link.change.number}`,
      "change.title": link.change.title,
      "user.name": owner.name,
      "actor.name": actor.name,
    },
    [owner.email],
    { entityType: "Project", entityId: p.id, link: projectLink(p.id) },
  );
}

/** Adds a member, changes their role (a project role id), or removes them (`roleId` null). */
export async function setMember(projectId: string, userId: string, roleId: string | null, actor: Actor) {
  await db.$transaction(async (tx) => {
    const p = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { ownerId: true } });
    const user = await tx.user.findUnique({ where: { id: userId }, select: { name: true, email: true, isActive: true } });
    if (!user) throw new ProjectError("That person no longer exists.");
    // Adding someone, or changing their role, needs an active person; removing anyone is allowed.
    if (roleId && !user.isActive) throw new ProjectError("Choose an active person.");
    if (!roleId) {
      if (p.ownerId === userId) throw new ProjectError("The project manager stays a member. Change the manager first.");
      await tx.projectMember.deleteMany({ where: { projectId, userId } });
      await audit(tx, projectId, actor, "project.member_removed", { detail: user.name });
    } else {
      const existing = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } }, select: { roleId: true } });
      const role = await tx.projectRole.findUnique({ where: { id: roleId }, select: { id: true, name: true, isActive: true } });
      if (!role || (!role.isActive && role.id !== existing?.roleId)) throw new ProjectError("Check the highlighted fields.", { roleId: ["Choose an active role."] });
      await tx.projectMember.upsert({ where: { projectId_userId: { projectId, userId } }, update: { roleId }, create: { projectId, userId, roleId } });
      await audit(tx, projectId, actor, "project.member_set", { detail: `${user.name} (${role.name})` });
      if (!existing && userId !== actor.id) await memberAddedNotice(tx, projectId, user, role.name, actor);
    }
  });
}

/**
 * Phase 185: a member's User Status, as in the reference. An inactive member stays on the
 * project (with their role) but is on the bench: the role gives them nothing and they are not
 * offered as an owner. The project manager stays active.
 */
export async function setMemberStatus(projectId: string, userId: string, active: boolean, actor: Actor) {
  await db.$transaction(async (tx) => {
    const p = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { ownerId: true } });
    const m = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } }, select: { isActive: true, user: { select: { name: true } } } });
    if (!m) throw new ProjectError("That person is not a member of the project.");
    if (!active && p.ownerId === userId) throw new ProjectError("The project manager stays active. Change the manager first.");
    if (m.isActive === active) return;
    await tx.projectMember.update({ where: { projectId_userId: { projectId, userId } }, data: { isActive: active } });
    await audit(tx, projectId, actor, "project.member_status", { detail: `${m.user.name}: ${active ? "Active" : "Inactive"}` });
  });
}

export async function saveTask(
  projectId: string,
  taskId: string | null,
  input: Partial<TaskInput>,
  actor: Actor,
  /** `templateId` (a new task only): the task template it is added from (Phase 187); no form can post it. */
  options: { custom?: Record<string, unknown>; templateId?: string | null } = {},
) {
  // An edit starts from the task as it is: a form that left a field out (a task layout hides it) keeps its value.
  const current = taskId ? await db.projectTask.findFirst({ where: { id: taskId, projectId, ...LIVE_TASK } }) : null;
  if (taskId && !current) throw new ProjectError("That task no longer exists.");
  const data = parse(TaskSchema, {
    ...(current
      ? {
          title: current.title,
          description: current.description,
          milestoneId: current.milestoneId,
          ownerId: current.ownerId,
          startDate: current.startDate,
          dueDate: current.dueDate,
          percent: current.percent,
          estimatedHours: current.estimatedHours,
          priorityId: current.priorityId,
          taskTypeId: current.taskTypeId,
          groupId: current.groupId,
          actualStart: current.actualStart,
          actualEnd: current.actualEnd,
          additionalCost: current.additionalCost,
          notifyBeforeMinutes: current.notifyBeforeMinutes,
          notifyBeforeEndMinutes: current.notifyBeforeEndMinutes,
        }
      : {}),
    ...input,
  } as TaskInput);
  return db.$transaction(async (tx) => {
    // Phase 190: the project row first, the order the milestone trash takes (project, milestone,
    // tasks), so a task saved into a milestone going to the trash waits instead of deadlocking.
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR NO KEY UPDATE`;
    const project = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { settings: true, startDate: true, endDate: true, status: { select: { statusType: true, systemKey: true } } } });
    const rules = readRules(project.settings);
    // Phase 190: the milestone is held (FOR SHARE) until this commits, so it cannot go to the trash
    // while the task goes into it; one already there is not offered. Locked before the task itself,
    // in the order the trash takes them.
    const milestone = data.milestoneId
      ? ((await tx.$queryRaw<{ done: boolean }[]>`SELECT done FROM "ProjectMilestone" WHERE id = ${data.milestoneId} AND "projectId" = ${projectId} AND "deletedAt" IS NULL FOR SHARE`)[0] ?? null)
      : null;
    if (data.milestoneId && !milestone) throw new ProjectError("That milestone is not part of this project.");
    // The task module's additional fields, when the form showed them (a form without keeps them).
    const cf = await applyRecordFields(tx, "TASK", options.custom, current?.customFields ?? {});
    if (cf?.errors) throw new ProjectError("Check the highlighted fields.", cf.errors);
    const custom = cf ? { customFields: cf.values } : {};
    const status = data.percent >= 100 ? "COMPLETED" : data.percent > 0 ? "IN_PROGRESS" : "OPEN";
    if (rules.restrictCompleted) {
      if (!current && (complete(project.status) || milestone?.done)) throw new ProjectError("Tasks cannot be added to a completed project or milestone.");
      const parentDone = current?.milestoneId ? Boolean((await tx.projectMilestone.findUnique({ where: { id: current.milestoneId }, select: { done: true } }))?.done) : false;
      if (current && (complete(project.status) || parentDone || current.status === "COMPLETED") && (changedFields(current, data, ["percent"]).length || cf?.changes.length)) {
        throw new ProjectError("This task is complete, or its project or milestone is: only its progress can change.");
      }
    }
    if (rules.strict) {
      const why = scheduleProblem(project, { startDate: data.startDate ?? null, dueDate: data.dueDate ?? null });
      if (why) throw new ProjectError(why, { dueDate: [why] });
    }
    if (rules.clearActualEndOnReopen && current?.status === "COMPLETED" && status !== "COMPLETED") data.actualEnd = null;
    // Completing a task records when, unless an actual end was given (the reference does the same).
    const stamp = (before: string | null) => (status === "COMPLETED" && before !== "COMPLETED" && !data.actualEnd ? { actualEnd: endingAt(new Date(), data.actualStart) } : {});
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
      // Phase 183: nor while a task it waits on is still open (a new task waits on none).
      if (before && actor.type === "user") {
        const open = await openPredecessors(tx, "project", String(before.id));
        if (open.length) throw new ProjectError(dependencyMessage(open), { percent: [dependencyMessage(open)] });
      }
    };
    if (taskId) {
      // Held, so its milestone's trash either takes it as saved here or finds it already moved out.
      const [held] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "ProjectTask" WHERE id = ${taskId} AND "projectId" = ${projectId} AND "trashedAt" IS NULL FOR UPDATE`;
      const t = held ? await tx.projectTask.findUnique({ where: { id: held.id } }) : null;
      if (!t) throw new ProjectError("That task no longer exists.");
      await checkClosable(t);
      const updated = await tx.projectTask.update({ where: { id: taskId }, data: { ...data, status, ...custom, ...stamp(t.status) } });
      await notifyTaskSaved(tx, "project", projectId, shapeOfProjectTask(t), shapeOfProjectTask(updated), actor, updated.id);
      await audit(tx, projectId, actor, "project.task_updated", { detail: `${data.title} (${data.percent}%)` });
      await notifyOwner(t.ownerId);
      if (rules.aggregateEffort) await recomputeEffort(tx, projectId);
      return t;
    }
    await checkClosable(null);
    const n = await tx.projectTask.count({ where: { projectId } });
    // The task template it comes from, held until the task is in (a template deleted meanwhile is simply not named).
    const templateId = options.templateId ? ((await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "TaskTemplate" WHERE id = ${options.templateId} FOR SHARE`)[0]?.id ?? null) : null;
    const t = await tx.projectTask.create({ data: { ...data, status, projectId, sortOrder: n, createdById: actor.id, templateId, ...custom, ...stamp(null) } });
    await notifyTaskSaved(tx, "project", projectId, null, shapeOfProjectTask(t), actor, t.id);
    await audit(tx, projectId, actor, "project.task_added", { detail: data.title });
    await notifyOwner(null);
    if (rules.aggregateEffort) await recomputeEffort(tx, projectId);
    return t;
  });
}

export async function deleteTask(projectId: string, taskId: string, actor: Actor) {
  const files = await db.$transaction(async (tx) => {
    const t = await tx.projectTask.findFirst({ where: { id: taskId, projectId, ...LIVE_TASK } });
    if (!t) throw new ProjectError("That task no longer exists.");
    // Its own files go with it (the rows by cascade, the stored files once this commits).
    const files = await tx.attachment.findMany({ where: { projectTaskId: taskId }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
    await tx.taskTimer.deleteMany({ where: { taskId } });
    await tx.projectTask.delete({ where: { id: taskId } });
    await audit(tx, projectId, actor, "project.task_deleted", { detail: t.title });
    const p = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { settings: true } });
    if (readRules(p.settings).aggregateEffort) await recomputeEffort(tx, projectId);
    return files;
  });
  // Best effort: the task is gone either way.
  if (files.length) await removeFiles(files).catch(() => undefined);
}

export async function trashProject(id: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    // Phase 189: when, so the trash can say it and the purge can count the 30 days.
    await tx.project.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
    await audit(tx, id, actor, "project.deleted");
  });
}

/** Phase 189: days a project stays in the trash before it is deleted for good (the reference's 30). */
export const PROJECT_TRASH_DAYS = 30;

/**
 * Phase 189: deletes one trashed project for good, with its milestones, tasks, members, links,
 * comments and logged time (the database takes them with it), and the stored files of the
 * project, its milestones and its tasks once that is done. The row is locked first, so a project
 * restored at the same moment is left alone. False when it is no longer in the trash. `actor`
 * null: the purge.
 */
export async function deleteProjectForGood(id: string, actor: Actor | null) {
  const files = await db.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Project" WHERE id = ${id} AND "isDeleted" = true FOR UPDATE`;
    if (!locked) return null;
    const p = await tx.project.findUniqueOrThrow({ where: { id }, select: { number: true, title: true } });
    const files = await tx.attachment.findMany({
      where: { OR: [{ projectId: id }, { milestone: { projectId: id } }, { projectTask: { projectId: id } }] },
      select: { storageKey: true, fileName: true, mimeType: true, size: true },
    });
    // Timers name their task by id only (not a foreign key): they go by hand.
    const taskIds = (await tx.projectTask.findMany({ where: { projectId: id }, select: { id: true } })).map((t) => t.id);
    if (taskIds.length) await tx.taskTimer.deleteMany({ where: { taskId: { in: taskIds } } });
    await tx.project.delete({ where: { id } });
    // The history row outlives the project: Setup's audit log still tells who deleted what.
    await tx.auditLog.create({
      data: { actorId: actor?.id ?? null, actorType: actor ? "user" : "system", action: "project.purged", entityType: "Project", entityId: id, changes: { detail: `${await projectRef(p.number)} ${p.title}` } },
    });
    return files;
  });
  if (files === null) return false;
  // Best effort: the project is gone either way.
  if (files.length) await removeFiles(files).catch(() => undefined);
  return true;
}

/**
 * Phase 189: Delete on the project list's Trash, for the selected trashed projects the person may
 * delete (checked on the trash itself, as Restore is). Returns how many went.
 */
export async function deleteProjectsForGood(user: ScopedUser, ids: string[], actor: Actor): Promise<number> {
  const scope = projectWhereFor(user, "delete");
  if (!scope || !ids.length) return 0;
  const allowed = await db.project.findMany({ where: { AND: [{ ...scope, isDeleted: true }, { id: { in: ids } }] }, select: { id: true } });
  let done = 0;
  for (const { id } of allowed) if (await deleteProjectForGood(id, actor)) done++;
  return done;
}

/** Phase 189: deletes for good the projects trashed more than the days kept ago (the worker runs it daily; Phase 381: days from Setup > Data retention). */
export async function purgeTrashedProjects(now = new Date(), days?: number) {
  const before = daysBefore(now, days ?? (await trashDays()));
  const old = await db.project.findMany({ where: { isDeleted: true, deletedAt: { lt: before } }, select: { id: true } });
  let done = 0;
  for (const { id } of old) if (await deleteProjectForGood(id, null)) done++;
  return done;
}

/**
 * Phase 178: the project page's Close and Reopen. Close moves the project to the Closed status
 * (the first active completed one when Closed is switched off), Reopen to the status projects
 * start in; both go through the project's save, so its closure rules, actual dates and cost,
 * notifications and history apply as when the status is changed on the form.
 */
export async function setProjectClosed(id: string, close: boolean, actor: Actor) {
  const p = await db.project.findUnique({ where: { id }, select: { title: true, isDeleted: true } });
  if (!p || p.isDeleted) throw new ProjectError("That project no longer exists.");
  let statusId: string;
  if (close) {
    const rows = await db.projectStatus.findMany({ where: { isActive: true, statusType: "COMPLETED" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, systemKey: true } });
    const s = rows.find((r) => r.systemKey === "closed") ?? rows.find((r) => r.systemKey !== "canceled") ?? rows[0];
    if (!s) throw new ProjectError("Set up an active completed project status first (Setup > Project management > Project statuses).");
    statusId = s.id;
  } else {
    statusId = await defaultProjectStatusId();
  }
  return saveProject(id, { title: p.title, statusId }, actor);
}

/** Phase 178: the projects either side of this one, by number, among those the person may see (Previous: the newer one). */
export async function projectNeighbours(user: ScopedUser, number: number): Promise<{ newer: string | null; older: string | null }> {
  const scope = projectWhereFor(user, "view");
  if (!scope) return { newer: null, older: null };
  const [newer, older] = await Promise.all([
    db.project.findFirst({ where: { AND: [scope, { number: { gt: number } }] }, orderBy: { number: "asc" }, select: { id: true } }),
    db.project.findFirst({ where: { AND: [scope, { number: { lt: number } }] }, orderBy: { number: "desc" }, select: { id: true } }),
  ]);
  return { newer: newer?.id ?? null, older: older?.id ?? null };
}

/**
 * Phase 175: Restore on the project list's Trash, for the selected deleted projects the person may
 * delete (projectAccess no longer sees a deleted project, so the delete scope is checked on the
 * trash itself). Returns how many came back.
 */
export async function restoreProjects(user: ScopedUser, ids: string[], actor: Actor): Promise<number> {
  const scope = projectWhereFor(user, "delete");
  if (!scope || !ids.length) return 0;
  const allowed = await db.project.findMany({ where: { AND: [{ ...scope, isDeleted: true }, { id: { in: ids } }] }, select: { id: true } });
  for (const { id } of allowed) {
    await db.$transaction(async (tx) => {
      await tx.project.update({ where: { id }, data: { isDeleted: false, deletedAt: null } });
      await audit(tx, id, actor, "project.restored");
    });
  }
  return allowed.length;
}

/** Overall progress: tasks weighted by estimate when given, else equally. Pure. */
export function projectProgress(tasks: { percent: number; estimatedHours: number | null }[]) {
  if (!tasks.length) return 0;
  const weight = (t: { estimatedHours: number | null }) => (t.estimatedHours && t.estimatedHours > 0 ? t.estimatedHours : 1);
  const total = tasks.reduce((s, t) => s + weight(t), 0);
  return Math.round(tasks.reduce((s, t) => s + weight(t) * t.percent, 0) / total);
}
