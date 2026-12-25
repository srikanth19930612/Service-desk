// Phase 369: what a dashboard needs to draw its widgets for one person, shared by the dashboard page and the
// editor of the standard layouts in Setup (which shows them with the administrator's own data).
import type { ChartKind } from "@/lib/dashboards/look";
import type { CurrentUser } from "@/lib/auth/session";
import type { FrameTarget } from "./dashboard-charts";
import { dashboardScopes } from "@/lib/dashboards/scopes";
import { trendPeriod } from "@/lib/dashboard-data";
import { heatMode } from "@/lib/dashboards/analytics";
import type { CrossKey } from "@/lib/dashboards/cross-filter";
import type { DashboardRange } from "@/lib/dashboards/range";
import { picksIn, widgetParams } from "@/lib/dashboards/picks";
import type { ActivityWidgetKey, DashboardKey, HelpdeskWidgetKey, WidgetKey } from "@/lib/dashboard-layout";
import { dashboardClock } from "@/lib/dashboard-modules";
import { getSetting } from "@/lib/settings";
import { ModuleWidget, type ModuleCtx } from "./dashboard-module-widgets";
import { dashboardCtx, Widget } from "./dashboard-widgets";

export { dashboardScopes };

/** A function drawing each widget of the dashboard, narrowed by the site and group ("" for all). */
/**
 * Renders the widgets of one built-in dashboard for the person, narrowed by the site and group.
 * Phase 374: `frame` is the dashboard they are shown on when that is a custom one, so their menus
 * link to it. Phase 437: `chosen` is the address's parameters, which hold the choices made inside
 * widgets (a trend's period, what a chart counts by).
 */
export async function widgetNodes(
  user: CurrentUser,
  dashboard: DashboardKey,
  opts: { siteId: string; groupId: string; chosen?: Record<string, unknown>; range?: DashboardRange; cross?: Partial<Record<CrossKey, string>>; frame?: FrameTarget; chart?: ChartKind },
): Promise<(key: string) => React.ReactNode> {
  const scopes = dashboardScopes(user);
  const { siteId, groupId } = opts;
  // Phase 437: the Activities dashboard counts requests too, with the same filters.
  if (dashboard === "helpdesk" || dashboard === "activities") {
    if (!scopes.requests) return () => null;
    // Widgets show requests in the person's scope, narrowed to one site and/or group if chosen
    // ("none": without one). Phase 371: archived requests stay out, as on the request list.
    // Phase 386: a priority or technician chosen from a number ("Filter the dashboard by this")
    // narrows every widget, and its links keep it (the request list reads the same names).
    const { priority, technician } = opts.cross ?? {};
    const scope = {
      AND: [
        scopes.requests,
        { archivedAt: null },
        ...(siteId ? [{ siteId: siteId === "none" ? null : siteId }] : []),
        ...(groupId ? [{ groupId: groupId === "none" ? null : groupId }] : []),
        ...(priority ? [{ priorityId: priority === "none" ? null : priority }] : []),
        ...(technician ? [{ technicianId: technician === "none" ? null : technician }] : []),
      ],
    };
    const filters = { ...(siteId ? { site: siteId } : {}), ...(groupId ? { group: groupId } : {}), ...(priority ? { priority } : {}), ...(technician ? { technician } : {}) };
    const ctx = dashboardCtx(user, scope, await getSetting("requests"), {
      trend: trendPeriod(opts.chosen?.trend),
      heat: heatMode(opts.chosen?.heat),
      picks: picksIn(opts.chosen ?? {}),
      chosen: widgetParams(opts.chosen ?? {}),
      range: opts.range,
      filters,
      frame: opts.frame ?? dashboard,
      chart: opts.chart,
    });
    return function helpdeskWidget(key: string) {
      return <Widget k={key as HelpdeskWidgetKey | ActivityWidgetKey} ctx={ctx} />;
    };
  }
  const ctx: ModuleCtx = {
    dashboard: opts.frame ?? dashboard,
    chart: opts.chart,
    filter: { site: siteId, group: groupId },
    clock: await dashboardClock(new Date()),
    problems: scopes.problems,
    changes: scopes.changes,
    assets: scopes.assets,
    projects: scopes.projects,
    releases: scopes.releases,
    purchases: scopes.purchases,
    contracts: scopes.contracts,
    cmdb: scopes.cmdb,
    software: scopes.software,
  };
  return function moduleWidget(key: string) {
    return <ModuleWidget k={key as WidgetKey} ctx={ctx} />;
  };
}
