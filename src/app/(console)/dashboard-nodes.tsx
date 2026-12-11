// Phase 369: what a dashboard needs to draw its widgets for one person, shared by Home and the
// editor of the standard layouts in Setup (which shows them with the administrator's own data).
import type { ChartKind } from "@/lib/dashboards/look";
import type { CurrentUser } from "@/lib/auth/session";
import type { FrameTarget } from "./dashboard-charts";
import { assetWhereFor } from "@/lib/assets/scope";
import { can } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { ciWhereFor } from "@/lib/cmdb/service";
import { contractWhereFor } from "@/lib/contracts/service";
import { purchaseWhereFor } from "@/lib/purchases/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { trendPeriod } from "@/lib/dashboard-data";
import type { DashboardKey, HelpdeskWidgetKey, WidgetKey } from "@/lib/dashboard-layout";
import { dashboardClock } from "@/lib/dashboard-modules";
import { problemWhereFor } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { ModuleWidget, type ModuleCtx } from "./dashboard-module-widgets";
import { dashboardCtx, Widget } from "./dashboard-widgets";

/** The view scopes of the dashboards' modules (null: none of that module). */
export function dashboardScopes(user: CurrentUser) {
  return {
    requests: requestWhereFor(user, "view"),
    problems: problemWhereFor(user, "view"),
    changes: changeWhereFor(user, "view"),
    assets: assetWhereFor(user, "view"),
    projects: projectWhereFor(user, "view"),
    // Phase 373
    releases: releaseWhereFor(user, "view"),
    purchases: purchaseWhereFor(user, "view"),
    contracts: contractWhereFor(user, "view"),
    cmdb: ciWhereFor(user, "view"),
    // Software and licences have no scope of their own: the assets view right shows them all.
    software: can(user, "assets", "view") ? {} : null,
  };
}

/** A function drawing each widget of the dashboard, narrowed by the site and group ("" for all). */
/**
 * Renders the widgets of one built-in dashboard for the person, narrowed by the site and group.
 * Phase 374: `frame` is the dashboard they are shown on when that is a custom one, so their menus
 * link to it.
 */
export async function widgetNodes(
  user: CurrentUser,
  dashboard: DashboardKey,
  opts: { siteId: string; groupId: string; trend?: unknown; frame?: FrameTarget; chart?: ChartKind },
): Promise<(key: string) => React.ReactNode> {
  const scopes = dashboardScopes(user);
  const { siteId, groupId } = opts;
  if (dashboard === "helpdesk") {
    if (!scopes.requests) return () => null;
    // Widgets show requests in the person's scope, narrowed to one site and/or group if chosen
    // ("none": without one). Phase 371: archived requests stay out, as on the request list.
    const scope = {
      AND: [scopes.requests, { archivedAt: null }, ...(siteId ? [{ siteId: siteId === "none" ? null : siteId }] : []), ...(groupId ? [{ groupId: groupId === "none" ? null : groupId }] : [])],
    };
    const filters = { ...(siteId ? { site: siteId } : {}), ...(groupId ? { group: groupId } : {}) };
    const ctx = dashboardCtx(user, scope, await getSetting("requests"), { trend: trendPeriod(opts.trend), filters, frame: opts.frame, chart: opts.chart });
    return function helpdeskWidget(key: string) {
      return <Widget k={key as HelpdeskWidgetKey} ctx={ctx} />;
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
