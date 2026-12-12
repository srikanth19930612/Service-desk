// Phase 380: saved reports on custom dashboards. Who may see a report is decided here, for the
// person looking (never the dashboard's owner): the reports view right, and the report is theirs or
// shared. The editor offers the reports its owner may open; a dashboard shows each report only to
// viewers who may open it.
import { can, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

export type ReportRow = { id: string; name: string; config: unknown; ownerId: string; isShared: boolean };

/** Whether the person may open the report. */
export const mayOpenReport = (user: CurrentUser, report: ReportRow | null | undefined): report is ReportRow =>
  Boolean(report) && can(user, "reports", "view") && (report!.ownerId === user.id || report!.isShared);

const SELECT = { id: true, name: true, config: true, ownerId: true, isShared: true } as const;

/** The reports the person may add to a dashboard: their own first, then shared ones, by name. */
export async function reportsFor(user: CurrentUser): Promise<{ id: string; name: string; mine: boolean }[]> {
  if (!can(user, "reports", "view")) return [];
  const rows = await db.report.findMany({ where: { OR: [{ ownerId: user.id }, { isShared: true }] }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, ownerId: true }, take: 300 });
  const out = rows.map((r) => ({ id: r.id, name: r.name, mine: r.ownerId === user.id }));
  return [...out.filter((r) => r.mine), ...out.filter((r) => !r.mine)];
}

/** The reports a dashboard shows, by id (one deleted since is missing). */
export async function reportRows(ids: string[]): Promise<Map<string, ReportRow>> {
  if (!ids.length) return new Map();
  const rows = await db.report.findMany({ where: { id: { in: [...new Set(ids)] } }, select: SELECT });
  return new Map(rows.map((r) => [r.id, r]));
}

/** Whether the person may add this report to a dashboard (they may open it). */
export async function reportAvailableTo(user: CurrentUser, id: string): Promise<boolean> {
  const row = await db.report.findUnique({ where: { id }, select: SELECT }).catch(() => null);
  return mayOpenReport(user, row);
}
