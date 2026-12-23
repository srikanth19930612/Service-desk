// One list of tasks across requests, problems, changes, releases and projects, plus standalone
// activities. Each source is filtered by its own module's scoping, so the list never shows a
// task on a record the person could not open.
import type { TaskStatus } from "@/generated/prisma/client";
import { activityWhereFor } from "@/lib/activities";
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { LIVE_TASK } from "@/lib/projects/trash";
import { problemWhereFor } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { dayIsOver, endOfDay } from "@/lib/tasks/progress";
import { zoneOf } from "@/lib/time";

export const OPEN_TASK: TaskStatus[] = ["OPEN", "IN_PROGRESS", "ON_HOLD"];

export type TaskRow = {
  id: string;
  title: string;
  status: TaskStatus;
  dueAt: Date | null;
  /** Phase 411: `dueAt` is a calendar day kept at midnight UTC (a project task's), shown without a time. */
  wholeDay: boolean;
  /** Open and past its due time; a project task, once its due day is over for the person looking. */
  overdue: boolean;
  owner: string | null;
  ownerId: string | null;
  module: string;
  ref: string;
  parentTitle: string;
  href: string;
  /** The task's own page (activities: the activity). */
  taskHref: string;
};

export type TaskFilter = { who: "mine" | "all"; open: boolean };

/** At most `limit` tasks, soonest due first (undated last). `more` says the list was cut. */
export async function listTasks(user: CurrentUser, filter: TaskFilter, limit = 200, now = new Date()) {
  const take = limit + 1;
  const zone = zoneOf(user);
  const base = (t: BaseTask, wholeDay = false) => baseRow(t, wholeDay, now, zone);
  const task = { ...(filter.who === "mine" ? { ownerId: user.id } : {}), ...(filter.open ? { status: { in: OPEN_TASK } } : {}) };
  const order = [{ dueAt: { sort: "asc" as const, nulls: "last" as const } }, { createdAt: "asc" as const }];
  const owner = { select: { name: true } };
  const [requests, itsm, ops] = await Promise.all([getSetting("requests"), getSetting("itsm"), getSetting("operations")]);
  const reqScope = requestWhereFor(user, "view");
  const prbScope = problemWhereFor(user, "view");
  const chgScope = changeWhereFor(user, "view");
  const relScope = releaseWhereFor(user, "view");
  const prjScope = projectWhereFor(user, "view");
  const actScope = activityWhereFor(user, "view");

  const sources: Promise<TaskRow[]>[] = [
    reqScope
      ? db.requestTask
          .findMany({ where: { ...task, request: { AND: [reqScope, { isDeleted: false }] } }, orderBy: order, take, include: { owner, request: { select: { number: true, kind: true, subject: true } } } })
          .then((rows) => rows.map((t) => ({ ...base(t), module: "Request", ref: formatRef(t.request, requests), parentTitle: t.request.subject, href: `/requests/${t.request.number}?tab=tasks`, taskHref: `/tasks/request/${t.id}` })))
      : none(),
    work(prbScope, "problem", "Problem", itsm.problemPrefix, "/problems"),
    work(chgScope, "change", "Change", itsm.changePrefix, "/changes"),
    work(relScope, "release", "Release", itsm.releasePrefix, "/releases"),
    prjScope
      ? db.projectTask
          .findMany({
            where: { ...task, ...LIVE_TASK, project: { AND: [prjScope, { isDeleted: false }] } },
            orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
            take,
            include: { owner, project: { select: { id: true, number: true, title: true } } },
          })
          .then((rows) =>
            rows.map((t) => ({ ...base({ ...t, dueAt: t.dueDate }, true), module: "Project", ref: `${ops.projectPrefix}${t.project.number}`, parentTitle: t.project.title, href: `/projects/${t.project.id}`, taskHref: `/tasks/project/${t.id}` })),
          )
      : none(),
    actScope
      ? db.activity
          .findMany({ where: { AND: [actScope, task] }, orderBy: order, take, include: { owner } })
          .then((rows) => rows.map((t) => ({ ...base(t), module: "Activity", ref: "Activity", parentTitle: "", href: `/activities/${t.id}`, taskHref: `/activities/${t.id}` })))
      : none(),
  ];

  function work(scope: object | null, rel: "problem" | "change" | "release", module: string, prefix: string, path: string): Promise<TaskRow[]> {
    if (!scope) return none();
    return db.workTask
      .findMany({
        where: { ...task, [rel]: { AND: [scope, { isDeleted: false }] } },
        orderBy: order,
        take,
        include: { owner, problem: { select: { number: true, title: true } }, change: { select: { number: true, title: true } }, release: { select: { number: true, title: true } } },
      })
      .then((rows) =>
        rows.flatMap((t) => {
          const parent = t[rel];
          return parent ? [{ ...base(t), module, ref: `${prefix}${parent.number}`, parentTitle: parent.title, href: `${path}/${parent.number}`, taskHref: `/tasks/work/${t.id}` }] : [];
        }),
      );
  }

  const all = (await Promise.all(sources)).flat();
  // A task due on a day is due by the end of it.
  const due = (r: TaskRow) => (r.dueAt && r.wholeDay ? endOfDay(r.dueAt, zone) : r.dueAt)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  all.sort((a, b) => due(a) - due(b));
  return { rows: all.slice(0, limit), more: all.length > limit };
}

const none = async (): Promise<TaskRow[]> => [];

type BaseTask = { id: string; title: string; status: TaskStatus; dueAt: Date | null; ownerId: string | null; owner: { name: string } | null };

function baseRow(t: BaseTask, wholeDay: boolean, now: Date, zone: string) {
  const past = t.dueAt && (wholeDay ? dayIsOver(t.dueAt, now, zone) : t.dueAt < now);
  const overdue = Boolean(past && OPEN_TASK.includes(t.status));
  return { id: t.id, title: t.title, status: t.status, dueAt: t.dueAt, wholeDay, overdue, owner: t.owner?.name ?? null, ownerId: t.ownerId };
}
