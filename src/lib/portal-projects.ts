// Phase 365: projects in the self-service portal, for their members. A requester who is an active
// member of a project that is not in the trash sees it there: a list of their projects and a
// read-only page each. How much of a project shows is the console's own rule (accessFrom in
// lib/projects/service.ts), asked as "a member with nothing to change": the project always, its
// milestones and tasks only where the person's project role gives view on them, narrowed to the
// milestones or tasks they own where the role's visibility says so (seesMilestone, seesTask).
// Everything is read by membership on the server; a project the person is not an active member of
// reads as none. Nothing here opens the console: its layout turns every non-technician away, and
// its project actions start from the module grant a requester does not hold.
// Server only.
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { accessFrom, MEMBER_VIEW_ONLY, projectProgress, seesMilestone, seesTask } from "@/lib/projects/service";
import { LIVE_MILESTONE, LIVE_TASK } from "@/lib/projects/trash";
import { getSetting } from "@/lib/settings";

type Viewer = Pick<CurrentUser, "id" | "userType">;

/** The portal's view of projects is for requesters; a technician's projects are in the console. */
export const seesPortalProjects = (user: Pick<CurrentUser, "userType">) => user.userType === "REQUESTER";

/** The projects a person follows in the portal: the ones they are an active member of, not in the trash. */
export const myProjectsWhere = (userId: string): Prisma.ProjectWhereInput => ({ isDeleted: false, members: { some: { userId, isActive: true } } });

export async function isProjectMember(user: Viewer) {
  if (!seesPortalProjects(user)) return false;
  return Boolean(await db.project.findFirst({ where: myProjectsWhere(user.id), select: { id: true } }));
}

/**
 * Does the portal show this person the Projects tab? Ticked in Setup > Portal settings, and the
 * person is a requester who is an active member of at least one project not in the trash.
 */
export async function showsProjectsTab(user: Viewer, navTabs: readonly string[]) {
  if (!navTabs.includes("projects")) return false;
  return isProjectMember(user);
}

const HEAD_SELECT = {
  number: true,
  code: true,
  title: true,
  startDate: true,
  endDate: true,
  percentComplete: true,
  status: { select: { name: true, color: true } },
  owner: { select: { name: true } },
} satisfies Prisma.ProjectSelect;

// What the progress figure is worked out from; read here and never handed on.
const PROGRESS_TASKS = { where: LIVE_TASK, select: { percent: true, estimatedHours: true } } as const;

export type MyProjectRow = {
  reference: string;
  number: number;
  code: string | null;
  title: string;
  status: { name: string; color: string | null };
  /** The project manager's name: the only member the portal names. */
  manager: string | null;
  startDate: Date | null;
  endDate: Date | null;
  /** The figure of the console's list: the manager's own percentage, else the tasks' progress. */
  progress: number;
};

type Head = Prisma.ProjectGetPayload<{ select: typeof HEAD_SELECT }>;
const row = (p: Head, prefix: string, tasks: { percent: number; estimatedHours: number | null }[]): MyProjectRow => ({
  reference: `${prefix}${p.number}`,
  number: p.number,
  code: p.code,
  title: p.title,
  status: p.status,
  manager: p.owner?.name ?? null,
  startDate: p.startDate,
  endDate: p.endDate,
  progress: p.percentComplete ?? projectProgress(tasks),
});

/** One page of the person's projects, newest first, with how many there are in all. */
export async function myProjects(user: Viewer, page: { skip: number; take: number }): Promise<{ rows: MyProjectRow[]; total: number }> {
  if (!seesPortalProjects(user)) return { rows: [], total: 0 };
  const where = myProjectsWhere(user.id);
  const [found, total, { projectPrefix }] = await Promise.all([
    db.project.findMany({ where, select: { ...HEAD_SELECT, tasks: PROGRESS_TASKS }, orderBy: { number: "desc" }, skip: page.skip, take: page.take }),
    db.project.count({ where }),
    getSetting("operations"),
  ]);
  return { rows: found.map((p) => row(p, projectPrefix, p.tasks)), total };
}

export type MyProjectMilestone = { id: string; title: string; status: { name: string; color: string | null }; startDate: Date | null; dueDate: Date | null };
export type MyProjectTask = {
  id: string;
  title: string;
  status: string;
  /** The task owner's name. */
  owner: string | null;
  /** The signed-in person owns it. */
  mine: boolean;
  startDate: Date | null;
  dueDate: Date | null;
  /** The milestone it belongs to, named only when that milestone is among the ones the person sees. */
  milestone: string | null;
};
export type MyProject = MyProjectRow & {
  description: string | null;
  /** The person's project role, by name. */
  role: string;
  /** Null: the person's role does not show milestones (or tasks). A list, possibly empty, otherwise. */
  milestones: MyProjectMilestone[] | null;
  tasks: MyProjectTask[] | null;
};

// What the read-only page is built from. The owner ids are read to apply the console's rule and
// are not handed on; no comments, notes, costs, hours, files, links, history or other members.
const PAGE_SELECT = {
  ...HEAD_SELECT,
  description: true,
  ownerId: true,
  createdById: true,
  milestones: {
    where: LIVE_MILESTONE,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, title: true, ownerId: true, startDate: true, dueDate: true, status: { select: { name: true, color: true } } },
  },
  tasks: {
    where: LIVE_TASK,
    orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { sortOrder: "asc" }],
    select: {
      id: true,
      title: true,
      status: true,
      ownerId: true,
      startDate: true,
      dueDate: true,
      percent: true,
      estimatedHours: true,
      owner: { select: { name: true } },
      milestone: { select: { id: true, title: true, ownerId: true } },
    },
  },
} satisfies Prisma.ProjectSelect;

/**
 * One of the person's projects by its number, as their project role shows it, or null: a project
 * they are not an active member of (or one in the trash) is not told apart from none.
 */
export async function myProject(user: Viewer, number: number): Promise<MyProject | null> {
  if (!seesPortalProjects(user) || !Number.isInteger(number) || number <= 0) return null;
  const p = await db.project.findFirst({
    where: { AND: [myProjectsWhere(user.id), { number }] },
    select: {
      ...PAGE_SELECT,
      members: { where: { userId: user.id, isActive: true }, select: { role: { select: { name: true, permissions: true, visibility: true } } } },
    },
  });
  const role = p?.members[0]?.role;
  if (!p || !role) return null;
  // The console's rule for a member who may change nothing. A role for "all projects" counts here
  // as the role of this membership only: it opens no other project in the portal.
  const access = accessFrom(MEMBER_VIEW_ONLY, { owner: p.ownerId === user.id, creator: p.createdById === user.id, role, wide: null });
  if (!access) return null;
  const { projectPrefix } = await getSetting("operations");
  const milestones = access.milestones.view ? p.milestones.filter((m) => seesMilestone(access, user.id, m)) : null;
  const shown = new Set(milestones?.map((m) => m.id));
  const tasks = access.tasks.view ? p.tasks.filter((t) => seesTask(access, user.id, t)) : null;
  return {
    ...row(p, projectPrefix, p.tasks),
    description: p.description,
    role: role.name,
    milestones: milestones?.map((m) => ({ id: m.id, title: m.title, status: m.status, startDate: m.startDate, dueDate: m.dueDate })) ?? null,
    tasks:
      tasks?.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        owner: t.owner?.name ?? null,
        mine: t.ownerId === user.id,
        startDate: t.startDate,
        dueDate: t.dueDate,
        milestone: t.milestone && shown.has(t.milestone.id) ? t.milestone.title : null,
      })) ?? null,
  };
}
