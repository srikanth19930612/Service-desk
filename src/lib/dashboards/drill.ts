// Phase 377: the records behind a dashboard number, for the drill-down pop-up. A number on a
// dashboard links to the requests list filtered the same way; the pop-up shows the first of exactly
// those requests, read with the list's own rules (its view, filters, column searches, the person's
// Time Filter), so its total is the list's total. Pick up and Assign in the pop-up go through the
// list's own bulk action.
import "server-only";
import { db } from "@/lib/db";
import { MODULE_READERS, moduleListParams, type AssignField, type DrillModule } from "@/lib/dashboards/drill-modules";
import { firstWeekday } from "@/lib/instance";
import { buildListWhere, maintenanceRequestIds, parseListParams, requestOrderBy, updatedByMeIds } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor, type ScopedUser } from "@/lib/requests/scope";
import { columnSearchIds, requestFieldDefs } from "@/lib/requests/sort-ids";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { effectiveTimeFilter } from "@/lib/requests/time-filter";
import { requestTimeFilterFor } from "@/lib/requests/time-filter-store";

/** How many records the pop-up shows; "Go to list" has them all. */
export const DRILL_ROWS = 20;

export type DrillRow = {
  id: string;
  number: number;
  ref: string;
  /** Phase 389: the record's own page. */
  href: string;
  subject: string;
  status: string;
  /** Who works on it: the technician (requests, problems), change owner or release engineer. */
  technician: string | null;
  group: string | null;
  due: string | null;
  /** Phase 437: that time as the person reads it (their zone and form). */
  dueText: string | null;
  /** Unassigned and the person may assign it: Pick up is offered. */
  pickUp: boolean;
  /** The person may assign it to someone. */
  assign: boolean;
};

export type Drill = {
  /** Phase 389: which list the records come from, and so which bulk action Pick up and Assign use. */
  module: "requests" | DrillModule;
  href: string;
  total: number;
  rows: DrillRow[];
  noun: { one: string; many: string };
  /** The headings of the "who" and "when" columns. */
  labels: { who: string; due: string };
  /** The selects of Assign, empty when the person may assign none of the rows. */
  assignFields: AssignField[];
  technicians: { id: string; name: string }[];
  groups: { id: string; name: string }[];
};

/** The search parameters of a requests-list address, or null when the address is not that list. */
export function requestListParams(href: string): Record<string, string | string[]> | null {
  let url: URL;
  try {
    url = new URL(href, "http://x.invalid");
  } catch {
    return null;
  }
  if (url.origin !== "http://x.invalid" || url.pathname !== "/requests") return null;
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const all = url.searchParams.getAll(key);
    out[key] = all.length === 1 ? all[0] : all;
  }
  return out;
}

/**
 * The requests behind a requests-list address for this person: how many there are, and the first
 * DRILL_ROWS in the list's order. Null when the address is not the requests list or the person may
 * not view requests.
 */
export async function drillRequests(user: ScopedUser & { id: string }, href: string, now = new Date()): Promise<Drill | null> {
  const sp = requestListParams(href);
  if (!sp) return null;
  // As the list page reads its address (src/app/(console)/requests/page.tsx).
  const p = parseListParams(sp);
  const extra = {
    fieldDefs: await requestFieldDefs(),
    searchIds: await columnSearchIds(p.cs),
    ...(p.view === "updated_by_me" ? { updatedIds: await updatedByMeIds(user.id) } : p.view === "from_maintenance" ? { maintenanceIds: await maintenanceRequestIds() } : {}),
    firstWeekday: await firstWeekday(),
  };
  const time = effectiveTimeFilter(p, p.range ? "all" : await requestTimeFilterFor(user.id));
  const where = buildListWhere(user, { ...p, ...time }, now, extra);
  if (!where) return null;
  const [total, found] = await Promise.all([
    db.request.count({ where }),
    db.request.findMany({
      where,
      orderBy: requestOrderBy(p),
      take: DRILL_ROWS,
      select: {
        id: true,
        number: true,
        kind: true,
        subject: true,
        technicianId: true,
        resolutionDueAt: true,
        status: { select: { name: true } },
        technician: { select: { name: true } },
        group: { select: { name: true } },
      },
    }),
  ]);
  // Pick up and Assign need the assign right on each request, as the list's bulk action checks.
  const assignScope = requestWhereFor(user, "assign");
  const assignable = assignScope && found.length ? new Set((await db.request.findMany({ where: { AND: [assignScope, { id: { in: found.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id)) : new Set<string>();
  const [technicians, groups] = assignable.size
    ? await Promise.all([
        db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      ])
    : [[], []];
  const prefixes = await getSetting("requests");
  const rows = await Promise.all(
    found.map(async (r) => ({
      id: r.id,
      number: r.number,
      ref: formatRef(r, prefixes),
      href: `/requests/${r.number}`,
      subject: r.subject,
      status: r.status.name,
      technician: r.technician?.name ?? null,
      group: r.group?.name ?? null,
      due: r.resolutionDueAt ? r.resolutionDueAt.toISOString() : null,
      dueText: r.resolutionDueAt ? formatDateTime(r.resolutionDueAt) : null,
      pickUp: assignable.has(r.id) && !r.technicianId,
      assign: assignable.has(r.id),
    })),
  );
  return {
    module: "requests",
    href,
    total,
    rows,
    noun: { one: "request", many: "requests" },
    labels: { who: "Technician", due: "Due by" },
    assignFields: assignable.size
      ? [
          { name: "technicianId", label: "Technician", options: technicians },
          { name: "groupId", label: "Group", options: groups },
        ]
      : [],
    technicians,
    groups,
  };
}

/**
 * Phase 389: the records behind a dashboard number that opens the requests, problems, changes or
 * releases list, read as that list reads its address. Null for any other address, or when the person
 * may not view that list.
 */
export async function drillRecords(user: ScopedUser & { id: string }, href: string, now = new Date()): Promise<Drill | null> {
  if (requestListParams(href)) return drillRequests(user, href, now);
  const list = moduleListParams(href);
  if (!list) return null;
  const read = await MODULE_READERS[list.module](user, list.sp, now, DRILL_ROWS);
  if (!read) return null;
  const rows: DrillRow[] = read.found.map((r) => ({
    id: r.id,
    number: r.number,
    ref: `${read.prefix}${r.number}`,
    href: `/${list.module}/${r.number}`,
    subject: r.title,
    status: r.status,
    technician: r.who,
    group: r.group,
    due: r.due ? r.due.toISOString() : null,
    dueText: r.due ? formatDateTime(r.due) : null,
    pickUp: read.assignable.has(r.id) && !r.taken,
    assign: read.assignable.has(r.id),
  }));
  return {
    module: list.module,
    href,
    total: read.total,
    rows,
    noun: { one: read.labels.one, many: read.labels.many },
    labels: { who: read.labels.who, due: read.labels.due },
    assignFields: read.assignable.size ? await read.assign() : [],
    technicians: [],
    groups: [],
  };
}
