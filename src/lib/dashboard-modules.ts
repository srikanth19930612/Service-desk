// Phase 367: the data behind the Problems, Changes and Projects dashboards. Every number is counted
// with the very conditions of the list it opens: the list's custom view address (`cv`), read back
// through the same catalogue and filter the list uses, within the person's view scope. So a bar's
// number is the total of the list behind it, with the dashboard's site and group kept. Server only.
import type { Prisma } from "@/generated/prisma/client";
import { catalogueOf, type ViewModule } from "@/lib/custom-view-catalogues";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import { CRITERIA_PARAM, criteriaParam, type Clock, type Condition } from "@/lib/record-criteria";
import { criteriaWhere } from "@/lib/record-criteria-where";
import { appTimeZone } from "@/lib/time";

/** The modules whose dashboards count through list conditions. */
export type CvModule = Extract<ViewModule, "problems" | "changes" | "projects" | "releases" | "purchases">;
const PATH: Record<CvModule, string> = { problems: "/problems", changes: "/changes", projects: "/projects", releases: "/releases", purchases: "/purchases" };
/** The modules whose records have a technician group (Phase 373: releases do, purchase orders do not). */
const GROUPED: CvModule[] = ["problems", "changes", "releases"];

/** The dashboard's own filter: a site's id and a technician group's id ("none": no group), "" for all. */
export type DashFilter = { site: string; group: string };

/** The site and group as list conditions. Projects and purchase orders have no technician group, so the group is left out. */
export function filterConditions(module: CvModule, f: DashFilter): Condition[] {
  const out: Condition[] = [];
  if (f.site) out.push(f.site === "none" ? { field: "siteId", operator: "isEmpty" } : { field: "siteId", operator: "is", value: f.site });
  if (f.group && GROUPED.includes(module)) out.push(f.group === "none" ? { field: "groupId", operator: "isEmpty" } : { field: "groupId", operator: "is", value: f.group });
  return out;
}

/** The list's address showing the records that match all the conditions. */
export function cvHref(module: CvModule, conditions: Condition[]): string {
  if (!conditions.length) return PATH[module];
  return `${PATH[module]}?${new URLSearchParams({ [CRITERIA_PARAM]: criteriaParam({ match: "all", conditions }) })}`;
}

/** The time, zone and first weekday a date condition is read with, as the lists read them. */
export async function dashboardClock(now: Date): Promise<Clock> {
  return { now, zone: appTimeZone(), firstWeekday: await firstWeekday() };
}

/** The records' filter for the conditions (the scope is added by the caller). */
export const conditionsWhere = (module: CvModule, conditions: Condition[], clock: Clock) => criteriaWhere({ match: "all", conditions }, catalogueOf(module), clock);

type Scopes = {
  problems: Prisma.ProblemWhereInput;
  changes: Prisma.ChangeWhereInput;
  projects: Prisma.ProjectWhereInput;
  releases: Prisma.ReleaseWhereInput;
  purchases: Prisma.PurchaseOrderWhereInput;
};
type Grouped = { key: string | null; count: number }[];

/** How many records in scope match the conditions. */
export async function countWhere<M extends CvModule>(module: M, scope: Scopes[M], conditions: Condition[], clock: Clock): Promise<number> {
  // Cast per model below; a declared type keeps the checker from building every model's union.
  const where: { AND: unknown[] } = { AND: [scope, conditionsWhere(module, conditions, clock)] };
  switch (module) {
    case "problems":
      return db.problem.count({ where: where as Prisma.ProblemWhereInput });
    case "changes":
      return db.change.count({ where: where as Prisma.ChangeWhereInput });
    case "releases":
      return db.release.count({ where: where as Prisma.ReleaseWhereInput });
    case "purchases":
      return db.purchaseOrder.count({ where: where as Prisma.PurchaseOrderWhereInput });
    default:
      return db.project.count({ where: where as Prisma.ProjectWhereInput });
  }
}

/** Counts per value of one column (a foreign key, or a choice such as the status), within scope and conditions. */
async function groupCounts<M extends CvModule>(module: M, scope: Scopes[M], conditions: Condition[], column: string, clock: Clock): Promise<Grouped> {
  // Cast per model below; a declared type keeps the checker from building every model's union.
  const where: { AND: unknown[] } = { AND: [scope, conditionsWhere(module, conditions, clock)] };
  const args = { by: [column], where, _count: { _all: true as const } };
  // A column named at run time: Prisma's groupBy types need a literal `by`, so it is called loosely.
  type GroupBy = (a: typeof args) => Promise<Record<string, unknown>[]>;
  const delegate =
    module === "problems" ? db.problem : module === "changes" ? db.change : module === "releases" ? db.release : module === "purchases" ? db.purchaseOrder : db.project;
  const rows = await (delegate.groupBy as unknown as GroupBy).call(delegate, args);
  return rows.map((r) => ({ key: (r[column] as string | null) ?? null, count: (r._count as { _all: number })._all }));
}

/** One bar or slice: what it counts, how many, and the list behind it. */
export type Slice = { key: string; label: string; value: number; href: string };

/**
 * The records in scope matching `base`, split by `field` (a column of the list's custom views, whose
 * `column` holds the value): one slice per option that has any, in the options' order, then "Not set"
 * for records without a value. Each slice's list adds "<field> is <value>" (or "is empty") to `base`.
 */
export async function slicesBy<M extends CvModule>(
  module: M,
  scope: Scopes[M],
  base: Condition[],
  field: string,
  options: { id: string; name: string }[],
  clock: Clock,
  noneLabel = "Not set",
): Promise<Slice[]> {
  const def = catalogueOf(module)[field];
  const column = def && "column" in def ? def.column : field;
  const counts = await groupCounts(module, scope, base, column, clock);
  const countOf = (key: string | null) => counts.find((c) => c.key === key)?.count ?? 0;
  const slices: Slice[] = options.map((o) => ({ key: o.id, label: o.name, value: countOf(o.id), href: cvHref(module, [...base, { field, operator: "is", value: o.id }]) }));
  const none = countOf(null);
  if (none) slices.push({ key: "none", label: noneLabel, value: none, href: cvHref(module, [...base, { field, operator: "isEmpty" }]) });
  return slices.filter((s) => s.value > 0);
}

/** A day as a list condition reads it (yyyy-mm-dd in the desk's zone), `days` from the clock's today. */
export function dayFrom(clock: Clock, days: number): string {
  const d = new Date(clock.now.getTime() + days * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: clock.zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export const OPEN_PROBLEM: Condition = { field: "status", operator: "is", value: ["OPEN", "IN_PROGRESS"] };
export const COMPLETED_PROBLEM: Condition = { field: "status", operator: "is", value: ["RESOLVED", "CLOSED", "CANCELLED"] };
export const OPEN_CHANGE: Condition = { field: "completedAt", operator: "isEmpty" };
/** Phase 373: a release still going (not completed), and a purchase order still to arrive (not received, closed, cancelled or rejected). */
export const OPEN_RELEASE: Condition = { field: "completedAt", operator: "isEmpty" };
export const OPEN_PURCHASE: Condition = { field: "status", operator: "isNot", value: ["RECEIVED", "CLOSED", "CANCELLED", "REJECTED"] };

/** Project statuses by type: "pending" (still going) and "completed", as the list's views read them. */
export async function projectStatusIds() {
  const statuses = await db.projectStatus.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, statusType: true, systemKey: true } });
  return {
    statuses,
    pending: statuses.filter((s) => s.statusType === "PENDING").map((s) => s.id),
    completed: statuses.filter((s) => s.statusType === "COMPLETED").map((s) => s.id),
    bySystemKey: (key: string) => statuses.find((s) => s.systemKey === key)?.id ?? null,
  };
}
