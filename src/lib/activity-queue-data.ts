// Loads the Activities queue: the requests a technician works on and the tasks they own across
// requests, problems, changes, releases, projects and standalone activities. Each source keeps
// its own module's scoping, so nothing shows that the person could not open.
import type { Prisma, TaskStatus } from "@/generated/prisma/client";
import { activityWhereFor, TASK_STATUS_LABEL } from "@/lib/activities";
import { type ActivityView, type QueueItem, type QueueSource, type Showing, TASK_STATUS_NAME } from "@/lib/activity-queue";
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { LIVE_TASK } from "@/lib/projects/trash";
import { OPEN_TASK } from "@/lib/my-tasks";
import { problemWhereFor } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { isOverdueNow } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { dayIsOver } from "@/lib/tasks/progress";
import { zoneOf } from "@/lib/time";

/** Rows read from each source at most; the list says so when one is cut. */
export const QUEUE_LIMIT = 500;

type Who = { owner: "ownerId" | "technicianId"; pending: object };

/**
 * Who and what a view takes, for one kind of record: `pending` is the kind's own "not done"
 * condition. The views follow the reference: mine, all mine, my groups' pending work, and mine
 * with my groups' unassigned work; "all" is every pending activity the person may see.
 */
function viewWhere(view: ActivityView, user: CurrentUser, { owner, pending }: Who): object | null {
  const mine = { [owner]: user.id };
  const groups = { groupId: { in: user.groupIds } };
  switch (view) {
    case "mine":
      return { AND: [mine, pending] };
    case "mine-all":
      return mine;
    case "group":
      return user.groupIds.length ? { AND: [groups, pending] } : null;
    case "mine-unassigned":
      return { AND: [pending, user.groupIds.length ? { OR: [mine, { AND: [groups, { [owner]: null }] }] } : mine] };
    case "all":
      return pending;
  }
}

const priority = { select: { id: true, name: true, color: true, sortOrder: true } };
const named = { select: { name: true } };
const taskInclude = { priority, owner: { select: { id: true, name: true } }, group: named };

type TaskRow = {
  id: string;
  title: string;
  status: TaskStatus;
  createdAt: Date;
  createdById: string | null;
  scheduledStart?: Date | null;
  scheduledEnd?: Date | null;
  priority: { id: string; name: string; color: string | null; sortOrder: number } | null;
  owner: { id: string; name: string } | null;
  group: { name: string } | null;
};

export async function loadQueue(user: CurrentUser, opts: { view: ActivityView; showing: Showing; from: Date; to: Date }, now = new Date()) {
  const take = QUEUE_LIMIT + 1;
  const zone = zoneOf(user);
  // Phase 411: a project task's due date is a day, on time until it ends where the person is.
  const past = (dueAt: Date, source: QueueSource) => (source === "project" ? dayIsOver(dueAt, now, zone) : dueAt < now);
  const created = { createdAt: { gte: opts.from, lt: opts.to } };
  const [requests, itsm, ops] = await Promise.all([getSetting("requests"), getSetting("itsm"), getSetting("operations")]);
  const taskWho = viewWhere(opts.view, user, { owner: "ownerId", pending: { status: { in: OPEN_TASK } } });
  const tasksWhere = opts.showing === "requests" || !taskWho ? null : { AND: [taskWho, created] };

  const task = (t: TaskRow, source: QueueSource, module: string, record: QueueItem["record"], href: string, dueAt: Date | null, site: string | null): QueueItem => ({
    key: `${module}-${t.id}`,
    id: t.id,
    source,
    kind: "task",
    number: null,
    ref: "",
    title: t.title,
    href,
    record,
    module,
    cardLabel: `${module} Task`,
    createdBy: t.createdById ?? "",
    createdAt: t.createdAt,
    dueAt,
    overdue: Boolean(dueAt && past(dueAt, source) && OPEN_TASK.includes(t.status)),
    status: TASK_STATUS_NAME[t.status],
    statusLabel: TASK_STATUS_LABEL[t.status],
    statusColor: null,
    done: !OPEN_TASK.includes(t.status),
    priority: t.priority,
    owner: t.owner?.name ?? null,
    ownerId: t.owner?.id ?? null,
    group: t.group?.name ?? null,
    site,
    scheduledStart: t.scheduledStart ?? null,
    scheduledEnd: t.scheduledEnd ?? null,
  });

  const reqScope = requestWhereFor(user, "view");
  const reqWho = viewWhere(opts.view, user, { owner: "technicianId", pending: { status: { statusType: "IN_PROGRESS" } } });
  const sources: Promise<QueueItem[]>[] = [
    opts.showing !== "tasks" && reqScope && reqWho
      ? db.request
          .findMany({
            where: { AND: [reqScope, { isDeleted: false, archivedAt: null }, reqWho, created] },
            orderBy: { createdAt: "desc" },
            take,
            include: { status: { select: { name: true, color: true, statusType: true } }, priority, technician: named, group: named, site: named, createdBy: named, requester: named },
          })
          .then((rows) =>
            rows.map((r) => {
              const ref = formatRef(r, requests);
              return {
                key: `request-${r.id}`,
                id: r.id,
                source: "request" as const,
                kind: "request" as const,
                number: r.number,
                ref,
                title: r.subject,
                href: `/requests/${r.number}`,
                record: null,
                module: "Request",
                cardLabel: `${r.kind === "INCIDENT" ? "Incident" : "Service"} Request ID: ${ref}`,
                createdBy: (r.createdBy ?? r.requester).name,
                createdAt: r.createdAt,
                dueAt: r.resolutionDueAt,
                overdue: isOverdueNow(r, now),
                status: r.status.name,
                statusLabel: r.status.name,
                statusColor: r.status.color,
                done: r.status.statusType === "COMPLETED",
                fcr: r.reopenCount === 0 && r.technicianReassignCount === 0 && r.groupReassignCount === 0,
                priority: r.priority,
                owner: r.technician?.name ?? null,
                ownerId: r.technicianId,
                group: r.group?.name ?? null,
                site: r.site?.name ?? null,
                scheduledStart: null,
                scheduledEnd: null,
              };
            }),
          )
      : none(),
  ];

  if (reqScope && tasksWhere)
    sources.push(
      db.requestTask
        .findMany({ where: { AND: [tasksWhere, { request: { AND: [reqScope, { isDeleted: false }] } }] }, orderBy: { createdAt: "desc" }, take, include: { ...taskInclude, request: { select: { number: true, kind: true, subject: true, site: named } } } })
        .then((rows) => rows.map((t) => task(t, "request-task", "Request", { label: `${formatRef(t.request, requests)} ${t.request.subject}`, href: `/requests/${t.request.number}?tab=tasks` }, `/tasks/request/${t.id}`, t.dueAt, t.request.site?.name ?? null))),
    );
  for (const [rel, module, scope, prefix, path] of [
    ["problem", "Problem", problemWhereFor(user, "view"), itsm.problemPrefix, "/problems"],
    ["change", "Change", changeWhereFor(user, "view"), itsm.changePrefix, "/changes"],
    ["release", "Release", releaseWhereFor(user, "view"), itsm.releasePrefix, "/releases"],
  ] as const) {
    if (!scope || !tasksWhere) continue;
    const parent = { select: { number: true, title: true, site: named } };
    sources.push(
      db.workTask
        .findMany({ where: { AND: [tasksWhere, { [rel]: { AND: [scope, { isDeleted: false }] } }] }, orderBy: { createdAt: "desc" }, take, include: { ...taskInclude, problem: parent, change: parent, release: parent } })
        .then((rows) =>
          rows.flatMap((t) => {
            const p = t[rel];
            return p ? [task(t, "work", module, { label: `${prefix}${p.number} ${p.title}`, href: `${path}/${p.number}` }, `/tasks/work/${t.id}`, t.dueAt, p.site?.name ?? null)] : [];
          }),
        ),
    );
  }
  const prjScope = projectWhereFor(user, "view");
  if (prjScope && tasksWhere)
    sources.push(
      db.projectTask
        .findMany({
          where: { AND: [tasksWhere, LIVE_TASK, { project: { AND: [prjScope, { isDeleted: false }] } }] },
          orderBy: { createdAt: "desc" },
          take,
          include: { ...taskInclude, milestone: { select: { title: true } }, project: { select: { id: true, number: true, title: true, site: named } } },
        })
        .then((rows) =>
          rows.map((t) =>
            task(
              { ...t, scheduledStart: t.startDate, scheduledEnd: t.dueDate },
              "project",
              t.milestone ? "Milestone" : "Project",
              { label: `${ops.projectPrefix}${t.project.number} ${t.project.title}${t.milestone ? ` › ${t.milestone.title}` : ""}`, href: `/projects/${t.project.id}` },
              `/tasks/project/${t.id}`,
              t.dueDate,
              t.project.site?.name ?? null,
            ),
          ),
        ),
    );
  const actScope = activityWhereFor(user, "view");
  if (actScope && tasksWhere)
    sources.push(
      db.activity
        .findMany({ where: { AND: [actScope, tasksWhere] as Prisma.ActivityWhereInput[] }, orderBy: { createdAt: "desc" }, take, include: taskInclude })
        .then((rows) => rows.map((t) => task(t, "activity", "General", null, `/activities/${t.id}`, t.dueAt, null))),
    );

  const lists = await Promise.all(sources);
  const items = lists.flatMap((l) => l.slice(0, QUEUE_LIMIT));
  // Tasks keep only their creator's id; name them in one read ("System" when there is none).
  const ids = [...new Set(items.filter((i) => i.kind === "task" && i.createdBy).map((i) => i.createdBy))];
  const names = new Map((ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  for (const i of items) if (i.kind === "task") i.createdBy = names.get(i.createdBy) ?? "System";

  // Every status the shown kinds can take, for the board's columns.
  const statuses: { name: string; color: string | null }[] = [];
  if (opts.showing !== "tasks") for (const s of await db.status.findMany({ where: { isActive: true }, select: { name: true, color: true } })) statuses.push(s);
  if (opts.showing !== "requests") for (const name of Object.values(TASK_STATUS_NAME)) statuses.push({ name, color: null });
  const [priorities, owners] = await Promise.all([
    db.priority.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, color: true } }),
    // Every technician is a column when grouping by owner, as in the reference.
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { items, more: lists.some((l) => l.length > QUEUE_LIMIT), statuses, priorities, owners };
}

const none = async (): Promise<QueueItem[]> => [];
