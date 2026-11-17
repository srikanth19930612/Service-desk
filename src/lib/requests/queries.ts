// List queries for the technician console (views, filters, sorting).
import { appTimeZone } from "@/lib/time";
import { DateTime } from "luxon";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requestWhereFor, type ScopedUser } from "./scope";
import { pageNumber, recordNumber } from "@/lib/record-number";
import { CriteriaSchema, type Criteria } from "./criteria";
import { criteriaWhere } from "./criteria-where";
import { orderFor, type SortDir } from "@/lib/list-table";
import { isRequestComputedSort, isRequestFieldSort, REQUEST_SORTS, requestSortOf, type RequestFieldSortKey, type RequestSortKey } from "./sort";
import { fieldColumnKey, fieldSearchFilters, type ListFieldDef } from "@/lib/list-fields";
import { KEY_PATTERN } from "./custom-fields";

/**
 * The request list's views. Phase 221 adds the reference's "My" views, Canceled requests, Pending
 * requests shared with me and All my groups (shown under My groups in the view menu, with a view per
 * group the person belongs to: `view=my_groups&group=<id>`).
 */
export const VIEWS = {
  open: "Open requests",
  mine: "My open requests",
  my_open_unassigned: "My open or unassigned",
  all_mine: "All my requests",
  my_overdue: "My overdue requests",
  my_due_today: "My requests due today",
  my_on_hold: "My requests on hold",
  my_completed: "My completed requests",
  unassigned: "Unassigned",
  overdue: "Overdue",
  due_today: "Due today",
  on_hold: "On hold",
  pending_approval: "Pending approval",
  created_today: "Created today",
  awaiting: "Awaiting update",
  cancel_flag: "Cancel flag raised",
  waiting_editor: "Waiting for the editor",
  following: "Following",
  shared: "Shared with me",
  pending_shared: "Pending requests shared with me",
  approved_by_me: "Approved by me",
  rejected_by_me: "Rejected by me",
  updated_by_me: "Updated by me",
  my_pending: "My pending requests or tasks",
  from_maintenance: "From maintenance",
  reportees: "Raised by my direct reportees",
  completed: "Completed",
  canceled: "Canceled requests",
  all: "All requests",
  my_groups: "All my groups",
  archived: "Archived requests",
  trash: "Trash",
} as const;
export type ViewKey = keyof typeof VIEWS;

/**
 * The database order of a list: its sort column either way (Phase 213, sort.ts), or newest first.
 * A sort worked out per request has no database order: the list pages through its ids
 * (requestSortIds), and the board and By template keep newest first within their columns.
 */
export function requestOrderBy(p: Pick<ListParams, "sort" | "dir">): Prisma.RequestOrderByWithRelationInput[] {
  if (!p.sort || isRequestComputedSort(p.sort) || isRequestFieldSort(p.sort)) return [{ createdAt: "desc" }, { number: "desc" }];
  return orderFor(REQUEST_SORTS[p.sort], p.dir) as Prisma.RequestOrderByWithRelationInput[];
}

/** The reference's "Requests updated during" choices; "" is all time (the default here). */
export const RANGES = {
  today: "Today",
  yesterday: "Yesterday",
  last7: "Last 7 days",
  last30: "Last 30 days",
  last_month: "Last month",
  this_month: "This month",
  custom: "Custom range",
} as const;
export type RangeKey = keyof typeof RANGES;

/**
 * Columns the list can search one by one (the reference's search row under the column heads):
 * each value matches as "contains", ignoring case. Dates are not searched this way.
 */
export const COLUMN_SEARCH = [
  "id",
  "subject",
  "requester",
  "technician",
  "group",
  "status",
  "priority",
  "category",
  "site",
  // Phase 234: the Phase 229 columns the reference's search row has a box for (names of records
  // the request points to, and two looked up in other tables); its dates, Tasks, Approval status,
  // Linked requests and Worklog timer have none.
  "createdBy",
  "department",
  "requestType",
  "mode",
  "level",
  "impact",
  "urgency",
  "subCategory",
  "item",
  "serviceCategory",
  "template",
  "sla",
  "editor",
  "lastUpdatedBy",
  "maintenance",
] as const;
export type ColumnSearchKey = (typeof COLUMN_SEARCH)[number];
/** Phase 234: column searches matched against requests looked up first (their history, maintenance runs). */
export const LOOKED_UP_SEARCH = ["lastUpdatedBy", "maintenance"] as const;
export type LookedUpSearchKey = (typeof LOOKED_UP_SEARCH)[number];
/** The requests each looked-up column search matched (columnSearchIds), by column. */
export type SearchIds = Partial<Record<LookedUpSearchKey, string[]>>;
/** The query parameter for a column's search box. */
export const columnSearchParam = (key: ColumnSearchKey) => `cs_${key}`;
/** Phase 222: the query parameter for an additional field column's search box (`cs_cf.<key>`). */
export const fieldSearchParam = (key: string) => `cs_${fieldColumnKey(key)}`;
/** Field search boxes the address may hold at most. */
const MAX_FIELD_SEARCHES = 20;

export type ListParams = {
  view: ViewKey;
  /** Search in columns: a value per column, all of them must match. */
  cs: Partial<Record<ColumnSearchKey, string>>;
  /** Phase 222: search in additional field columns, by field key; all of them must match too. */
  csf: Record<string, string>;
  /** Updated during: a preset, or custom with `from` / `to` (yyyy-mm-dd, both days included). */
  range: RangeKey | "";
  from: string;
  to: string;
  /** The advanced filter's conditions (match all or any), or null. */
  adv: Criteria | null;
  /** Due by on this day (yyyy-mm-dd, the app's time zone): the availability chart's day links. */
  due: string;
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
  /** Phase 213: the sort column (null: newest first) and its way; older sort names are read as their column. */
  sort: RequestSortKey | RequestFieldSortKey | null;
  dir: SortDir;
  page: number;
  /** Rows per page: 10, 25, 50, 75 or 100 (the reference's choices). */
  size: number;
  /** List rows, a board with a column per status, cards, a split list with a preview, or by template. */
  layout: "list" | "board" | "templates" | "card" | "split";
  /** Split layout: the request shown in the preview pane. */
  open: number | null;
};

const LAYOUTS = ["list", "board", "templates", "card", "split"] as const;

export function parseListParams(sp: Record<string, string | string[] | undefined>): ListParams {
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  // Own keys only: `in` would take "toString" as a view.
  const view = (Object.hasOwn(VIEWS, s("view")) ? s("view") : "open") as ViewKey;
  const { sort, dir } = requestSortOf(s("sort"), s("dir"));
  const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && DateTime.fromISO(v).isValid ? v : "");
  const cs: ListParams["cs"] = {};
  for (const key of COLUMN_SEARCH) {
    const v = s(columnSearchParam(key)).trim().slice(0, 100);
    if (v) cs[key] = v;
  }
  const csf: ListParams["csf"] = {};
  for (const [param, raw] of Object.entries(sp)) {
    const key = param.startsWith("cs_cf.") ? param.slice("cs_cf.".length) : "";
    const v = typeof raw === "string" ? raw.trim().slice(0, 100) : "";
    if (KEY_PATTERN.test(key) && v && Object.keys(csf).length < MAX_FIELD_SEARCHES) csf[key] = v;
  }
  return {
    view,
    cs,
    csf,
    range: (s("range") in RANGES ? s("range") : "") as RangeKey | "",
    from: day(s("from")),
    to: day(s("to")),
    adv: parseAdvanced(s("adv")),
    due: day(s("due")),
    q: s("q").trim(),
    statusId: s("status"),
    priorityId: s("priority"),
    groupId: s("group"),
    technicianId: s("technician"),
    kind: s("kind"),
    templateId: s("template"),
    serviceCategoryId: s("service"),
    sort,
    dir,
    page: pageNumber(s("page")),
    size: [10, 25, 50, 75, 100].includes(Number(s("size"))) ? Number(s("size")) : 25,
    layout: LAYOUTS.find((l) => l === s("layout")) ?? "list",
    open: Number(s("open")) > 0 ? Number(s("open")) : null,
  };
}

/**
 * One condition per filled column search box. Phase 234: Last updated by and Maintenance match the
 * requests looked up for them (`searchIds`); none looked up matches none.
 */
export function columnSearchWhere(cs: ListParams["cs"], searchIds: SearchIds = {}): Prisma.RequestWhereInput[] {
  const has = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const out: Prisma.RequestWhereInput[] = [];
  for (const key of COLUMN_SEARCH) {
    const v = cs[key];
    if (!v) continue;
    switch (key) {
      case "lastUpdatedBy":
      case "maintenance":
        out.push({ id: { in: searchIds[key] ?? [] } });
        break;
      case "serviceCategory":
        out.push({ template: { serviceCategory: { name: has(v) } } });
        break;
      case "id": {
        // The number, with or without its prefix ("INC-12", "#12", "12").
        const digits = v.match(/\d+/)?.[0];
        const n = digits && digits.length <= 9 ? Number(digits) : NaN;
        out.push(Number.isFinite(n) ? { number: n } : { id: { in: [] } });
        break;
      }
      case "subject":
        out.push({ subject: has(v) });
        break;
      case "requester":
        out.push({ requester: { OR: [{ name: has(v) }, { email: has(v) }] } });
        break;
      default:
        out.push({ [key]: { name: has(v) } });
    }
  }
  return out;
}

/** The advanced filter from its query parameter (JSON), or null when absent, empty or invalid. */
function parseAdvanced(raw: string): Criteria | null {
  if (!raw) return null;
  try {
    const r = CriteriaSchema.safeParse(JSON.parse(raw));
    return r.success && r.data.conditions.length ? r.data : null;
  } catch {
    return null;
  }
}

/** The span a time range covers, in the app's time zone: [from, to). Null: no limit. */
export function rangeSpan(p: Pick<ListParams, "range" | "from" | "to">, now = new Date()): { gte?: Date; lt?: Date } | null {
  const today = DateTime.fromJSDate(now, { zone: ZONE }).startOf("day");
  const span = (a: DateTime, b: DateTime) => ({ gte: a.toJSDate(), lt: b.toJSDate() });
  switch (p.range) {
    case "today":
      return span(today, today.plus({ days: 1 }));
    case "yesterday":
      return span(today.minus({ days: 1 }), today);
    case "last7":
      return span(today.minus({ days: 6 }), today.plus({ days: 1 }));
    case "last30":
      return span(today.minus({ days: 29 }), today.plus({ days: 1 }));
    case "this_month":
      return span(today.startOf("month"), today.startOf("month").plus({ months: 1 }));
    case "last_month":
      return span(today.startOf("month").minus({ months: 1 }), today.startOf("month"));
    case "custom": {
      const out: { gte?: Date; lt?: Date } = {};
      if (p.from) out.gte = DateTime.fromISO(p.from, { zone: ZONE }).startOf("day").toJSDate();
      if (p.to) out.lt = DateTime.fromISO(p.to, { zone: ZONE }).startOf("day").plus({ days: 1 }).toJSDate();
      return out.gte || out.lt ? out : null;
    }
    default:
      return null;
  }
}

/** Requests the person changed (anything but creating them), newest first; for "Updated by me". */
export async function updatedByMeIds(userId: string) {
  const rows = await db.$queryRaw<{ entityId: string }[]>`
    SELECT "entityId" FROM "AuditLog"
    WHERE "entityType" = 'Request' AND "actorId" = ${userId} AND "action" <> 'request.created' AND "entityId" IS NOT NULL
    GROUP BY "entityId" ORDER BY max("createdAt") DESC LIMIT 2000`;
  return rows.map((r) => r.entityId);
}

/** Requests raised by preventive maintenance schedules; for "From maintenance". */
export async function maintenanceRequestIds() {
  const rows = await db.auditLog.findMany({ where: { entityType: "Request", action: "maintenance.raised" }, select: { entityId: true }, orderBy: { createdAt: "desc" }, take: 2000 });
  return rows.map((r) => r.entityId).filter((id): id is string => Boolean(id));
}

/** What some views and searches need read first: ids from history, and (Phase 222) the active additional fields. */
export type ListExtra = { updatedIds?: string[]; maintenanceIds?: string[]; fieldDefs?: ListFieldDef[]; /** Phase 234 */ searchIds?: SearchIds };

/**
 * Phase 222: one condition per filled field search box. A field that is gone or switched off is
 * left out, as its column is; a box no value can match (no option label holds the words) matches nothing.
 */
export function fieldSearchWhere(csf: ListParams["csf"], defs: ListFieldDef[]): Prisma.RequestWhereInput[] {
  const out: Prisma.RequestWhereInput[] = [];
  for (const [key, q] of Object.entries(csf)) {
    const def = defs.find((d) => d.key === key);
    if (!def) continue;
    const filters = fieldSearchFilters(def, q);
    out.push(filters.length ? { OR: filters.map((f) => ({ customFields: f })) } : { id: { in: [] } });
  }
  return out;
}

const ZONE = appTimeZone();
const inProgress = { status: { statusType: "IN_PROGRESS" as const } };

/** Combines access scope, view and filters. Returns null when the user may not list requests. */
export function buildListWhere(user: ScopedUser, p: ListParams, now = new Date(), extra: ListExtra = {}): Prisma.RequestWhereInput | null {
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
  const overdue: Prisma.RequestWhereInput = { OR: [{ isOverdue: true }, { slaPausedAt: null, resolutionDueAt: { lt: now } }] };
  const dueToday: Prisma.RequestWhereInput = { resolutionDueAt: { gte: startOfDay.toJSDate(), lt: endOfDay.toJSDate() } };
  const onHold: Prisma.RequestWhereInput = { status: { statusType: "IN_PROGRESS", stopTimer: true } };
  const viewWhere: Record<ViewKey, Prisma.RequestWhereInput> = {
    open: inProgress,
    mine: { ...inProgress, technicianId: user.id },
    // Phase 221: the reference's views of the person's own requests ("my" is the technician).
    my_open_unassigned: { ...inProgress, OR: [{ technicianId: user.id }, { technicianId: null }] },
    all_mine: { technicianId: user.id },
    my_overdue: { AND: [inProgress, overdue, { technicianId: user.id }] },
    my_due_today: { AND: [inProgress, dueToday, { technicianId: user.id }] },
    my_on_hold: { AND: [onHold, { technicianId: user.id }] },
    my_completed: { status: { statusType: "COMPLETED" }, technicianId: user.id },
    unassigned: { ...inProgress, technicianId: null },
    overdue: { AND: [inProgress, overdue] },
    due_today: { AND: [inProgress, dueToday] },
    on_hold: onHold,
    pending_approval: { approvalStatus: "PENDING", status: { statusType: "IN_PROGRESS" } },
    created_today: { createdAt: { gte: startOfDay.toJSDate(), lt: endOfDay.toJSDate() } },
    // The requester wrote and no technician has replied since.
    awaiting: { ...inProgress, awaitingSince: { not: null } },
    // The requester asked to cancel (Phase 59), or the request waits for its editor (Phase 61).
    cancel_flag: { ...inProgress, cancelRequestedAt: { not: null } },
    waiting_editor: { ...inProgress, editorWaitingSince: { not: null } },
    following: { followers: { some: { userId: user.id } } },
    shared: { shares: { some: { userId: user.id } } },
    pending_shared: { ...inProgress, shares: { some: { userId: user.id } } },
    approved_by_me: { approvalStages: { some: { approvals: { some: { approverId: user.id, status: "APPROVED" } } } } },
    rejected_by_me: { approvalStages: { some: { approvals: { some: { approverId: user.id, status: "REJECTED" } } } } },
    updated_by_me: { id: { in: extra.updatedIds ?? [] } },
    // Open requests the person raised, or with an open task of theirs.
    my_pending: { OR: [{ ...inProgress, requesterId: user.id }, { tasks: { some: { ownerId: user.id, status: { notIn: ["COMPLETED", "CANCELED"] } } } }] },
    reportees: { requester: { reportingToId: user.id } },
    from_maintenance: { id: { in: extra.maintenanceIds ?? [] } },
    completed: { status: { statusType: "COMPLETED" } },
    canceled: { status: { systemKey: "canceled" } },
    all: {},
    // Open requests of the person's groups; a group's own view adds its `group` filter.
    my_groups: { ...inProgress, group: { members: { some: { userId: user.id } } } },
    archived: {},
    trash: {},
  };

  const filters: Prisma.RequestWhereInput[] = [viewWhere[p.view]];
  if (p.q) {
    const n = recordNumber(p.q);
    filters.push({
      OR: [
        { subject: { contains: p.q, mode: "insensitive" } },
        { requester: { name: { contains: p.q, mode: "insensitive" } } },
        { requester: { email: { contains: p.q, mode: "insensitive" } } },
        ...(n ? [{ number: n }] : []),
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
  // "Updated during": the request's last activity falls in the span.
  const span = rangeSpan(p, now);
  if (span) filters.push({ lastActivityAt: span });
  if (p.adv) filters.push(criteriaWhere(p.adv));
  filters.push(...columnSearchWhere(p.cs, extra.searchIds));
  filters.push(...fieldSearchWhere(p.csf, extra.fieldDefs ?? []));
  if (p.due) {
    const d = DateTime.fromISO(p.due, { zone: ZONE }).startOf("day");
    filters.push({ resolutionDueAt: { gte: d.toJSDate(), lt: d.plus({ days: 1 }).toJSDate() } });
  }
  return { AND: [base, ...filters] };
}

export const LIST_INCLUDE = {
  requester: { select: { name: true, email: true, isVip: true } },
  technician: { select: { name: true } },
  group: { select: { name: true } },
  status: { select: { name: true, color: true, statusType: true, stopTimer: true } },
  priority: { select: { name: true, color: true } },
} satisfies Prisma.RequestInclude;

/** True when the request is the viewer's and something happened since they last opened it (shown in bold). */
export function isUnreadFor(viewerId: string, r: { technicianId: string | null; technicianSeenAt: Date | null; lastActivityAt: Date }) {
  return r.technicianId === viewerId && (!r.technicianSeenAt || r.lastActivityAt > r.technicianSeenAt);
}

/** Records that the assigned technician has seen the request, without touching its "updated" time. */
export async function markSeenByTechnician(requestId: string) {
  await db.$executeRaw`UPDATE "Request" SET "technicianSeenAt" = now() WHERE "id" = ${requestId}`;
}

/** True when the resolution target has passed and the clock is still running. */
export function isOverdueNow(r: { isOverdue: boolean; resolutionDueAt: Date | null; slaPausedAt: Date | null; status: { statusType: string } }, now = new Date()) {
  if (r.status.statusType === "COMPLETED") return false;
  return r.isOverdue || Boolean(r.resolutionDueAt && !r.slaPausedAt && r.resolutionDueAt < now);
}
