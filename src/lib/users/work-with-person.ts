// Phase 300: what is still with a person, for their page in Setup > Users. Switching a technician off
// leaves their open requests, tasks and approvals where they are, and the setup that names them
// (SLA escalations, business rules, custom actions, category defaults, maintenance schedules,
// organization roles) as it is; since Phases 298 and 299 automation silently skips them. This lists
// both, so an admin can hand the work on and fix the setup.
import type { Prisma } from "@/generated/prisma/client";
import { chosenInAction, chosenInRuleActions } from "@/lib/automation/action-chosen";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { OPEN_STATUSES, PENDING_STATUSES } from "@/lib/problems/list";
import { pendingCabVoteWhere } from "@/lib/my-approvals";
import { getSetting } from "@/lib/settings";
import { pendingSignOffs } from "@/lib/stage-roles";
import { LIVE_MILESTONE, LIVE_TASK } from "@/lib/projects/trash";

/** A count of open work; `href` links the count, `items` (Phase 308) link each record instead. */
export type WorkCount = { key: string; label: string; count: number; href?: string; items?: { name: string; href: string }[] };
export type NamedIn = { key: string; label: string; items: { name: string; href: string }[] };
export type WorkWithPerson = { open: WorkCount[]; namedIn: NamedIn[] };

/** Pending and in an active level or stage, and with this person: theirs and not delegated, or delegated to them. */
const pendingFor = (userId: string) => ({ status: "PENDING" as const, OR: [{ approverId: userId, delegatedToId: null }, { delegatedToId: userId }] });

/** Phase 314: the records a line lists at most (oldest record first); its count says how many there are. */
export const LISTED_AT_MOST = 50;

/** Open work still assigned to or waiting on the person, and the setup that still names them. */
export async function workWithPerson(userId: string, options: { technician: boolean }): Promise<WorkWithPerson> {
  const pending = pendingFor(userId);
  const openTasks = { ownerId: userId, status: { notIn: ["COMPLETED" as const, "CANCELED" as const] }, request: { isDeleted: false } };
  const [requests, tasks, problems, changes, releases, requestApprovals, problemApprovals, changeApprovals, releaseApprovals] = await Promise.all([
    // The request list's "Open" view: an in-progress status (on hold included), not deleted or archived.
    db.request.count({ where: { technicianId: userId, isDeleted: false, archivedAt: null, status: { statusType: "IN_PROGRESS" } } }),
    db.requestTask.count({ where: openTasks }),
    // Phase 302: as the problem list's Open and Pending views count them, so the links match.
    db.problem.groupBy({ by: ["status"], where: { technicianId: userId, isDeleted: false, status: { in: [...OPEN_STATUSES, ...PENDING_STATUSES] } }, _count: true }),
    db.change.count({ where: { OR: [{ ownerId: userId }, { managerId: userId }], completedAt: null, isDeleted: false } }),
    db.release.count({ where: { OR: [{ managerId: userId }, { engineerId: userId }], completedAt: null, isDeleted: false } }),
    db.approval.count({ where: { ...pending, stage: { isActive: true, status: "PENDING", request: { isDeleted: false } } } }),
    db.problemApproval.count({ where: { ...pending, level: { isActive: true, status: "PENDING", problem: { isDeleted: false } } } }),
    db.changeApproval.count({ where: { ...pending, level: { isActive: true, status: "PENDING", change: { isDeleted: false } } } }),
    db.releaseApproval.count({ where: { ...pending, level: { isActive: true, status: "PENDING", release: { isDeleted: false } } } }),
  ]);
  const approvals = requestApprovals + problemApprovals + changeApprovals + releaseApprovals;
  // Phase 314: the tasks and approvals themselves, each linked (no list narrows to one person).
  const [taskItems, approvalItems] = await Promise.all([
    options.technician && tasks ? openTaskItems(userId, openTasks) : [],
    approvals ? approvalItemsFor(pending) : [],
  ]);
  // Phase 308: purchase orders whose current approval step names them (a step naming nobody is open
  // to everyone allowed to approve purchases, so it is no one's in particular).
  const waitingOrders = options.technician ? await purchaseOrdersWaitingOn(userId) : [];
  // Phase 309: their own CAB votes and stage sign-offs still waiting, as their approvals page lists them.
  const itsm = await getSetting("itsm");
  const [votes, signOffs] = await Promise.all([
    db.cabVote.findMany({
      where: pendingCabVoteWhere([userId]),
      select: { round: { select: { change: { select: { id: true, number: true, title: true } } } } },
      orderBy: { round: { change: { number: "asc" } } },
    }),
    pendingSignOffs(userId),
  ]);
  const voteItems = votes.map(({ round: { change: c } }) => ({ name: `${itsm.changePrefix}${c.number} ${c.title}`, href: `/changes/${c.number}` }));
  const signOffItems = signOffs.map((s) =>
    s.module === "CHANGE"
      ? { name: `${itsm.changePrefix}${s.number} ${s.title} (${s.stageLabel})`, href: `/changes/${s.number}` }
      : { name: `${itsm.releasePrefix}${s.number} ${s.title} (${s.stageLabel})`, href: `/releases/${s.number}` },
  );
  const problemCount = (statuses: readonly string[]) => problems.filter((g) => statuses.includes(g.status)).reduce((n, g) => n + g._count, 0);
  // Phase 324: their project work, each linked (no project list narrows to one person's tasks).
  const project = options.technician ? await projectWork(userId) : null;
  const open: WorkCount[] = [
    ...(options.technician
      ? [
          { key: "requests", label: "Open requests assigned", count: requests, href: `/requests?view=open&technician=${userId}` },
          { key: "tasks", label: "Open request tasks owned", count: tasks, items: taskItems },
          { key: "problems", label: "Open problems assigned", count: problemCount(OPEN_STATUSES), href: `/problems?view=open&person=${userId}` },
          { key: "pendingProblems", label: "Pending problems assigned", count: problemCount(PENDING_STATUSES), href: `/problems?view=pending&person=${userId}` },
          { key: "changes", label: "Open changes owned or managed", count: changes, href: `/changes?view=open&person=${userId}` },
          { key: "releases", label: "Open releases managed or engineered", count: releases, href: `/releases?view=open&person=${userId}` },
          ...(project ? project.open : []),
        ]
      : []),
    { key: "approvals", label: "Approvals waiting on them", count: approvals, items: approvalItems },
    { key: "cabVotes", label: "CAB votes waiting on them", count: voteItems.length, items: voteItems },
    { key: "signOffs", label: "Stage sign-offs waiting on them", count: signOffItems.length, items: signOffItems },
    { key: "purchaseApprovals", label: "Purchase orders waiting on their approval", count: waitingOrders.length, items: waitingOrders },
  ].filter((w) => w.count > 0);

  const [escalations, rules, actions, categories, schedules, scheduleTasks, roles, cabs, levels, ops, portal] = await Promise.all([
    db.slaEscalation.findMany({ where: { OR: [{ notifyUserIds: { has: userId } }, { reassignToId: userId }] }, select: { sla: { select: { id: true, name: true } } } }),
    // Small tables: their stored settings are read as the editors read them (Phases 292–293).
    db.businessRule.findMany({ select: { id: true, name: true, actions: true }, orderBy: { name: "asc" } }),
    db.customAction.findMany({ select: { id: true, name: true, kind: true, config: true }, orderBy: { name: "asc" } }),
    db.category.findMany({ where: { defaultTechnicianId: userId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.maintenanceSchedule.findMany({ where: { technicianId: userId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.maintenanceTask.findMany({ where: { ownerId: userId }, select: { schedule: { select: { id: true, name: true } } } }),
    db.orgRoleHolder.findMany({ where: { userId }, select: { role: { select: { id: true, name: true } } } }),
    // Phase 308: the CABs they sit on, and the purchase approval setup that names them.
    db.cabMember.findMany({ where: { userId }, select: { cab: { select: { id: true, name: true } } } }),
    db.purchaseApprovalLevel.findMany({ where: { approverIds: { has: userId } }, select: { id: true, name: true } }),
    getSetting("operations"),
    getSetting("portal"),
  ]);
  const unique = (items: { name: string; href: string }[]) => [...new Map(items.map((i) => [i.href, i])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const namedIn: NamedIn[] = [
    { key: "slas", label: "SLA escalations", items: unique(escalations.map((e) => ({ name: e.sla.name, href: `/admin/slas/${e.sla.id}` }))) },
    {
      key: "rules",
      label: "Business rules (Set technician)",
      items: rules.filter((r) => chosenInRuleActions(r.actions).fields.technician?.includes(userId)).map((r) => ({ name: r.name, href: `/admin/business-rules/${r.id}` })),
    },
    {
      key: "actions",
      label: "Custom actions",
      items: actions
        .filter((a) => {
          const c = chosenInAction(a.kind, a.config);
          return c.userIds.includes(userId) || Boolean(c.fields.technician?.includes(userId));
        })
        .map((a) => ({ name: a.name, href: `/admin/custom-actions/${a.id}` })),
    },
    { key: "categories", label: "Categories (default technician)", items: categories.map((c) => ({ name: c.name, href: `/admin/categories/${c.id}` })) },
    {
      key: "maintenance",
      label: "Maintenance schedules",
      items: unique([...schedules, ...scheduleTasks.map((t) => t.schedule)].map((s) => ({ name: s.name, href: `/maintenance/${s.id}` }))),
    },
    { key: "roles", label: "Organization roles held", items: unique(roles.map((r) => ({ name: r.role.name, href: `/admin/org-roles/${r.role.id}` }))) },
    { key: "cabs", label: "Change advisory boards (member)", items: unique(cabs.map((m) => ({ name: m.cab.name, href: `/admin/cabs/${m.cab.id}` }))) },
    {
      key: "purchaseApprovers",
      label: "Purchase approvals",
      items: [
        ...(ops.poDefaultApproverIds.includes(userId) ? [{ name: "Default approvers", href: "/admin/operations-settings" }] : []),
        ...unique(levels.map((l) => ({ name: l.name, href: `/admin/purchase-approvals/${l.id}` }))),
      ],
    },
    // Phase 399: a requester escalation contact (Setup > Portal settings).
    { key: "portalEscalations", label: "Escalations (contact)", items: portal.escalationUserIds.includes(userId) ? [{ name: "Escalation contacts", href: "/admin/portal-settings" }] : [] },
    ...(project ? [project.member] : []),
  ].filter((n) => n.items.length > 0);
  return { open, namedIn };
}

type Item = { name: string; href: string };

/** Phase 314: their open request tasks, by request number, each named "Task (request)" and linked to its page. */
async function openTaskItems(userId: string, where: Prisma.RequestTaskWhereInput): Promise<Item[]> {
  const [rows, requests] = await Promise.all([
    db.requestTask.findMany({
      where,
      orderBy: [{ request: { number: "asc" } }, { createdAt: "asc" }, { id: "asc" }],
      take: LISTED_AT_MOST,
      select: { id: true, title: true, request: { select: { number: true, kind: true } } },
    }),
    getSetting("requests"),
  ]);
  return rows.map((t) => ({ name: `${t.title} (${formatRef(t.request, requests)})`, href: `/tasks/request/${t.id}` }));
}

/**
 * Phase 314: the requests, problems, changes and releases whose approval waits on them, each linked
 * to where it is decided (as their approvals page links them), requests first, each kind by number.
 */
async function approvalItemsFor(pending: ReturnType<typeof pendingFor>): Promise<Item[]> {
  const take = LISTED_AT_MOST;
  const [requests, problems, changes, releases, prefixes, itsm] = await Promise.all([
    db.approval.findMany({ where: { ...pending, stage: { isActive: true, status: "PENDING", request: { isDeleted: false } } }, take, orderBy: [{ stage: { request: { number: "asc" } } }, { id: "asc" }], select: { stage: { select: { request: { select: { number: true, kind: true, subject: true } } } } } }),
    db.problemApproval.findMany({ where: { ...pending, level: { isActive: true, status: "PENDING", problem: { isDeleted: false } } }, take, orderBy: [{ level: { problem: { number: "asc" } } }, { id: "asc" }], select: { level: { select: { problem: { select: { number: true, title: true } } } } } }),
    db.changeApproval.findMany({ where: { ...pending, level: { isActive: true, status: "PENDING", change: { isDeleted: false } } }, take, orderBy: [{ level: { change: { number: "asc" } } }, { id: "asc" }], select: { level: { select: { change: { select: { number: true, title: true } } } } } }),
    db.releaseApproval.findMany({ where: { ...pending, level: { isActive: true, status: "PENDING", release: { isDeleted: false } } }, take, orderBy: [{ level: { release: { number: "asc" } } }, { id: "asc" }], select: { level: { select: { release: { select: { number: true, title: true } } } } } }),
    getSetting("requests"),
    getSetting("itsm"),
  ]);
  return [
    ...requests.map(({ stage: { request: r } }) => ({ name: `${formatRef(r, prefixes)} ${r.subject}`, href: `/requests/${r.number}?tab=approvals` })),
    ...problems.map(({ level: { problem: p } }) => ({ name: `${itsm.problemPrefix}${p.number} ${p.title}`, href: `/problems/${p.number}?tab=approvals` })),
    ...changes.map(({ level: { change: c } }) => ({ name: `${itsm.changePrefix}${c.number} ${c.title}`, href: `/changes/${c.number}?tab=stages` })),
    ...releases.map(({ level: { release: r } }) => ({ name: `${itsm.releasePrefix}${r.number} ${r.title}`, href: `/releases/${r.number}?tab=stages` })),
  ].slice(0, take);
}

/**
 * Phase 324: a person's project work, for technicians: the open tasks they own (not completed or
 * canceled) and open milestones they own (not closed), both outside the trash, and the open projects
 * they manage (not in a completed status), each linked; and the projects they are a member of, marked
 * when they are on the bench (Phase 185), linked to the Members tab where Hand over work (Phase 323)
 * gives their work to someone else. Projects in the trash are left out.
 */
async function projectWork(userId: string): Promise<{ open: WorkCount[]; member: NamedIn }> {
  const liveProject = { isDeleted: false };
  const taskWhere: Prisma.ProjectTaskWhereInput = { ownerId: userId, status: { notIn: ["COMPLETED", "CANCELED"] }, ...LIVE_TASK, project: liveProject };
  const milestoneWhere: Prisma.ProjectMilestoneWhereInput = { ownerId: userId, done: false, ...LIVE_MILESTONE, project: liveProject };
  const managedWhere: Prisma.ProjectWhereInput = { ownerId: userId, ...liveProject, status: { statusType: { not: "COMPLETED" } } };
  const take = LISTED_AT_MOST;
  const ref = { select: { id: true, number: true, title: true } } as const;
  const [taskCount, tasks, milestoneCount, milestones, managedCount, managed, memberships, ops] = await Promise.all([
    db.projectTask.count({ where: taskWhere }),
    db.projectTask.findMany({ where: taskWhere, take, orderBy: [{ project: { number: "asc" } }, { createdAt: "asc" }, { id: "asc" }], select: { id: true, title: true, project: ref } }),
    db.projectMilestone.count({ where: milestoneWhere }),
    db.projectMilestone.findMany({ where: milestoneWhere, take, orderBy: [{ project: { number: "asc" } }, { sortOrder: "asc" }, { id: "asc" }], select: { id: true, title: true, project: ref } }),
    db.project.count({ where: managedWhere }),
    db.project.findMany({ where: managedWhere, take, orderBy: { number: "asc" }, select: { id: true, number: true, title: true } }),
    db.projectMember.findMany({ where: { userId, project: liveProject }, orderBy: { project: { number: "asc" } }, select: { isActive: true, project: ref } }),
    getSetting("operations"),
  ]);
  const pref = (p: { number: number }) => `${ops.projectPrefix}${p.number}`;
  return {
    open: [
      { key: "projectTasks", label: "Open project tasks owned", count: taskCount, items: tasks.map((t) => ({ name: `${t.title} (${pref(t.project)})`, href: `/tasks/project/${t.id}` })) },
      { key: "projectMilestones", label: "Open project milestones owned", count: milestoneCount, items: milestones.map((m) => ({ name: `${m.title} (${pref(m.project)})`, href: `/projects/${m.project.id}/milestones/${m.id}` })) },
      { key: "projects", label: "Open projects managed", count: managedCount, items: managed.map((p) => ({ name: `${pref(p)} ${p.title}`, href: `/projects/${p.id}` })) },
    ],
    member: {
      key: "projectMembers",
      label: "Projects (member)",
      items: memberships.map((m) => ({ name: `${pref(m.project)} ${m.project.title}${m.isActive ? "" : " (on the bench)"}`, href: `/projects/${m.project.id}?tab=members` })),
    },
  };
}

/** Orders waiting for approval whose current step (the first one pending) names the person. */
async function purchaseOrdersWaitingOn(userId: string): Promise<{ name: string; href: string }[]> {
  const orders = await db.purchaseOrder.findMany({
    where: { status: "PENDING_APPROVAL", deletedAt: null, requestedById: { not: userId }, approvals: { some: { status: "PENDING", approverIds: { has: userId } } } },
    select: { id: true, number: true, title: true, approvals: { where: { status: "PENDING" }, orderBy: { sortOrder: "asc" }, take: 1, select: { approverIds: true } } },
    orderBy: { number: "asc" },
  });
  const prefix = (await getSetting("operations")).purchasePrefix;
  return orders.filter((o) => o.approvals[0]?.approverIds.includes(userId)).map((o) => ({ name: `${prefix}${o.number} ${o.title}`, href: `/purchases/${o.id}` }));
}
