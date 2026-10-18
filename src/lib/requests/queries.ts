// List queries for the technician console (views, filters, sorting).
import { appTimeZone } from "@/lib/time";
import { DateTime } from "luxon";
import type { Prisma } from "@/generated/prisma/client";
import { requestWhereFor, type ScopedUser } from "./scope";

export const VIEWS = {
  open: "Open requests",
  mine: "My open requests",
  unassigned: "Unassigned",
  overdue: "Overdue",
  due_today: "Due today",
  on_hold: "On hold",
  pending_approval: "Pending approval",
  created_today: "Created today",
  awaiting: "Awaiting update",
  following: "Following",
  shared: "Shared with me",
  completed: "Completed",
  all: "All requests",
  archived: "Archived requests",
  trash: "Trash",
} as const;
export type ViewKey = keyof typeof VIEWS;

export const SORTS = {
  newest: { label: "Newest first", orderBy: { createdAt: "desc" } },
  oldest: { label: "Oldest first", orderBy: { createdAt: "asc" } },
  due: { label: "Due soonest", orderBy: { resolutionDueAt: { sort: "asc", nulls: "last" } } },
  updated: { label: "Recently updated", orderBy: { lastActivityAt: "desc" } },
  number: { label: "Number", orderBy: { number: "desc" } },
} as const satisfies Record<string, { label: string; orderBy: Prisma.RequestOrderByWithRelationInput }>;
export type SortKey = keyof typeof SORTS;

export type ListParams = {
  view: ViewKey;
  q: string;
  statusId: string;
  priorityId: string;
  groupId: string;
  technicianId: string;
  kind: string;
  /** Request template id, or "none" for requests without one. */
  templateId: string;
  /** Service category of the request's template ("template categories"). */
  serviceCategoryId: string;
  sort: SortKey;
  page: number;
  /** Rows per page: 25, 50 or 100. */
  size: number;
  /** List rows, or a board with a column per status. */
  layout: "list" | "board" | "templates";
};

export function parseListParams(sp: Record<string, string | string[] | undefined>): ListParams {
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const view = (s("view") in VIEWS ? s("view") : "open") as ViewKey;
  const sort = (s("sort") in SORTS ? s("sort") : "newest") as SortKey;
  return {
    view,
    q: s("q").trim(),
    statusId: s("status"),
    priorityId: s("priority"),
    groupId: s("group"),
    technicianId: s("technician"),
    kind: s("kind"),
    templateId: s("template"),
    serviceCategoryId: s("service"),
    sort,
    page: Math.max(1, Number(s("page")) || 1),
    size: [25, 50, 100].includes(Number(s("size"))) ? Number(s("size")) : 25,
    layout: s("layout") === "board" ? "board" : s("layout") === "templates" ? "templates" : "list",
  };
}

const ZONE = appTimeZone();
const inProgress = { status: { statusType: "IN_PROGRESS" as const } };

/** Combines access scope, view and filters. Returns null when the user may not list requests. */
export function buildListWhere(user: ScopedUser, p: ListParams, now = new Date()): Prisma.RequestWhereInput | null {
  const scope = requestWhereFor(user, "view");
  if (!scope) return null;
  // Trash lists deleted requests, so it needs the scope without the isDeleted filter.
  const { isDeleted: _ignored, ...scopeWithoutDeleted } = scope;
  void _ignored;
  // Archived requests only show in their own view (and the trash).
  const base: Prisma.RequestWhereInput =
    p.view === "trash" ? { ...scopeWithoutDeleted, isDeleted: true } : p.view === "archived" ? { ...scope, archivedAt: { not: null } } : { ...scope, archivedAt: null };

  const startOfDay = DateTime.fromJSDate(now, { zone: ZONE }).startOf("day");
  const endOfDay = startOfDay.plus({ days: 1 });
  const viewWhere: Record<ViewKey, Prisma.RequestWhereInput> = {
    open: inProgress,
    mine: { ...inProgress, technicianId: user.id },
    unassigned: { ...inProgress, technicianId: null },
    overdue: { ...inProgress, OR: [{ isOverdue: true }, { slaPausedAt: null, resolutionDueAt: { lt: now } }] },
    due_today: { ...inProgress, resolutionDueAt: { gte: startOfDay.toJSDate(), lt: endOfDay.toJSDate() } },
    on_hold: { status: { statusType: "IN_PROGRESS", stopTimer: true } },
    pending_approval: { approvalStatus: "PENDING" },
    created_today: { createdAt: { gte: startOfDay.toJSDate(), lt: endOfDay.toJSDate() } },
    // The requester wrote and no technician has replied since.
    awaiting: { ...inProgress, awaitingSince: { not: null } },
    following: { followers: { some: { userId: user.id } } },
    shared: { shares: { some: { userId: user.id } } },
    completed: { status: { statusType: "COMPLETED" } },
    all: {},
    archived: {},
    trash: {},
  };

  const filters: Prisma.RequestWhereInput[] = [viewWhere[p.view]];
  if (p.q) {
    const n = Number(p.q.replace(/^[A-Za-z]+-/, ""));
    filters.push({
      OR: [
        { subject: { contains: p.q, mode: "insensitive" } },
        { requester: { name: { contains: p.q, mode: "insensitive" } } },
        { requester: { email: { contains: p.q, mode: "insensitive" } } },
        ...(Number.isInteger(n) && n > 0 ? [{ number: n }] : []),
      ],
    });
  }
  if (p.statusId) filters.push({ statusId: p.statusId });
  if (p.priorityId) filters.push({ priorityId: p.priorityId });
  if (p.groupId) filters.push({ groupId: p.groupId === "none" ? null : p.groupId });
  if (p.technicianId) filters.push({ technicianId: p.technicianId === "none" ? null : p.technicianId });
  if (p.kind === "INCIDENT" || p.kind === "SERVICE_REQUEST") filters.push({ kind: p.kind });
  if (p.templateId) filters.push({ templateId: p.templateId === "none" ? null : p.templateId });
  if (p.serviceCategoryId) filters.push({ template: { serviceCategoryId: p.serviceCategoryId } });
  return { AND: [base, ...filters] };
}

export const LIST_INCLUDE = {
  requester: { select: { name: true, email: true } },
  technician: { select: { name: true } },
  group: { select: { name: true } },
  status: { select: { name: true, color: true, statusType: true, stopTimer: true } },
  priority: { select: { name: true, color: true } },
} satisfies Prisma.RequestInclude;

/** True when the resolution target has passed and the clock is still running. */
export function isOverdueNow(r: { isOverdue: boolean; resolutionDueAt: Date | null; slaPausedAt: Date | null; status: { statusType: string } }, now = new Date()) {
  if (r.status.statusType === "COMPLETED") return false;
  return r.isOverdue || Boolean(r.resolutionDueAt && !r.slaPausedAt && r.resolutionDueAt < now);
}
