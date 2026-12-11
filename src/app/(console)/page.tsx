import { DateTime } from "luxon";
import { ChevronDown, LayoutGrid, MapPin, Plus, Settings, Users } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { HomeTabs } from "@/components/home-tabs";
import { AutoSubmitSelect } from "@/components/screens-client";
import { ButtonLink, cx, menuItem, PageHeader } from "@/components/ui";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { trendPeriod } from "@/lib/dashboard-data";
import { DASHBOARD_KEYS, DASHBOARDS, isDashboardKey, parseLayout, type DashboardKey, type HelpdeskWidgetKey, type WidgetKey } from "@/lib/dashboard-layout";
import { dashboardClock } from "@/lib/dashboard-modules";
import { db } from "@/lib/db";
import { problemWhereFor } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { appTimeZone } from "@/lib/time";
import { arrangeDashboardAction } from "./dashboard/arrange-actions";
import { DashboardArranger } from "./dashboard-arranger";
import { customiseHref } from "./dashboard-charts";
import { ModuleWidget, type ModuleCtx } from "./dashboard-module-widgets";
import { dashboardCtx, Widget } from "./dashboard-widgets";

/** Where each dashboard's New button goes, and the module whose create right it needs. */
const NEW_RECORD: Record<DashboardKey, { href: string; module: string; label: string }> = {
  helpdesk: { href: "/requests/new", module: "requests", label: "New" },
  problems: { href: "/problems/new", module: "problems", label: "New problem" },
  changes: { href: "/changes/new", module: "changes", label: "New change" },
  assets: { href: "/assets/new", module: "assets", label: "New asset" },
  projects: { href: "/projects/new", module: "projects", label: "New project" },
};

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const sp = await searchParams;
  // Phase 367: the dashboards the person may see: each needs the view scope of its module.
  const scopes = {
    requests: requestWhereFor(user, "view"),
    problems: problemWhereFor(user, "view"),
    changes: changeWhereFor(user, "view"),
    assets: assetWhereFor(user, "view"),
    projects: projectWhereFor(user, "view"),
  };
  const available = DASHBOARD_KEYS.filter((k) => scopes[DASHBOARDS[k].module]);
  if (!available.length) {
    return <PageHeader title={`Welcome, ${user.name}`} description="You do not have access to any dashboard." />;
  }
  const dashboard: DashboardKey = isDashboardKey(sp.dashboard) && available.includes(sp.dashboard) ? sp.dashboard : available[0];
  const def = DASHBOARDS[dashboard];
  const siteId = typeof sp.site === "string" ? sp.site : "";
  // Assets and projects have no technician group: their dashboards leave the group filter out.
  const groupId = def.group && typeof sp.group === "string" ? sp.group : "";
  const [settings, row, sites, groups] = await Promise.all([
    getSetting("requests"),
    db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } }),
    db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    def.group ? db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
  ]);
  const layout = parseLayout(row?.dashboardLayout, dashboard);
  const filters = { ...(siteId ? { site: siteId } : {}), ...(groupId ? { group: groupId } : {}) };
  /** The address of a dashboard with the current filters (the group only where it applies). */
  const hrefOf = (k: DashboardKey, extra: Record<string, string> = {}) => {
    const q = new URLSearchParams({ ...(k === "helpdesk" ? {} : { dashboard: k }), ...(siteId ? { site: siteId } : {}), ...(groupId && DASHBOARDS[k].group ? { group: groupId } : {}), ...extra });
    const s = q.toString();
    return s ? `/?${s}` : "/";
  };

  // Every widget's content (one function per dashboard kind).
  let nodeOf: (key: string) => React.ReactNode;
  if (dashboard === "helpdesk") {
    // Widgets show requests in the person's scope, narrowed to one site and/or group if chosen.
    const scope = { AND: [scopes.requests!, ...(siteId ? [{ siteId }] : []), ...(groupId ? [{ groupId: groupId === "none" ? null : groupId }] : [])] };
    const ctx = dashboardCtx(user, scope, settings, { trend: trendPeriod(sp.trend), filters });
    nodeOf = (key) => <Widget k={key as HelpdeskWidgetKey} ctx={ctx} />;
  } else {
    const ctx: ModuleCtx = {
      dashboard,
      filter: { site: siteId, group: groupId },
      clock: await dashboardClock(new Date()),
      problems: scopes.problems,
      changes: scopes.changes,
      assets: scopes.assets,
      projects: scopes.projects,
    };
    nodeOf = (key) => <ModuleWidget k={key as WidgetKey} ctx={ctx} />;
  }
  // Phase 368: arranging on the dashboard itself. Every widget it offers is drawn, so one added
  // back shows as it will look.
  const arranging = sp.arrange === "1";
  const labelOf = new Map<string, string>(def.widgets.map((w) => [w.key, w.label]));
  const body = arranging ? (
    <>
      {sp.error === "empty" ? (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          Keep at least one widget on the dashboard.
        </p>
      ) : null}
      <DashboardArranger
        title={`Arrange your ${def.label} dashboard`}
        layout={layout.map((w) => ({ key: w.key, label: labelOf.get(w.key) ?? w.key, size: w.size }))}
        widgets={def.widgets.map((w) => ({ key: w.key, label: w.label, size: w.size }))}
        nodes={Object.fromEntries(def.widgets.map((w) => [w.key, nodeOf(w.key)]))}
        action={arrangeDashboardAction}
        hidden={{ dashboard, site: siteId, group: groupId }}
        cancelHref={hrefOf(dashboard)}
      />
    </>
  ) : (
    <div className="grid gap-4 lg:grid-cols-2">
      {layout.map((w) => (
        <div key={w.key} className={w.size === "full" ? "lg:col-span-2" : undefined}>
          {nodeOf(w.key)}
        </div>
      ))}
    </div>
  );

  // One segment of the joined Site / Group filter: an icon inside a borderless select, with a
  // caret drawn after it. The outline gives way to an indigo border for keyboard focus.
  const filterSelect =
    "h-full cursor-pointer appearance-none rounded-[0.75rem] border border-transparent bg-transparent pl-8 pr-8 text-[0.8125rem] font-semibold text-sd-text focus:outline-none focus-visible:border-indigo-500";
  const caret = <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-500" aria-hidden />;
  // A greeting for the time of day in the desk's time zone, above the title.
  const now = DateTime.now().setZone(appTimeZone());
  const greeting = now.hour < 12 ? "Good morning" : now.hour < 18 ? "Good afternoon" : "Good evening";
  const newRecord = NEW_RECORD[dashboard];
  return (
    <div>
      <HomeTabs bleed />
      <div className="mb-5 flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1>
            <span className="block text-[1.875rem] font-extrabold leading-10 tracking-[-0.03em] text-sd-title">
              {greeting}, {user.name.split(" ")[0]}
            </span>
            <span className="sr-only">{def.label} dashboard</span>
          </h1>
          <div className="flex items-center gap-1 text-[0.875rem] font-medium text-sd-muted">
            {/* Phase 367: the dashboard switcher (the reference's drop-down of dashboards). */}
            <details data-menu="dashboards" className="relative">
              <summary
                aria-label={`Dashboard: ${def.label}. Switch dashboard`}
                className="inline-flex cursor-pointer list-none items-center gap-1 rounded-md px-1 font-semibold text-sd-text hover:bg-white hover:text-indigo-700 [&::-webkit-details-marker]:hidden"
              >
                {def.label} dashboard
                <ChevronDown className="h-3.5 w-3.5" aria-hidden />
              </summary>
              <div className="absolute left-0 top-full z-30 mt-1 w-52 rounded-[0.875rem] border border-sd-border bg-white p-1.5 shadow-pop">
                {available.map((k) => (
                  <Link key={k} href={hrefOf(k)} aria-current={k === dashboard ? "page" : undefined} className={cx(menuItem, k === dashboard && "font-medium text-indigo-700")}>
                    {DASHBOARDS[k].label}
                  </Link>
                ))}
              </div>
            </details>
            <span aria-hidden>·</span>
            <span>{now.toFormat("cccc d LLLL")}</span>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Form action="/" prefetch={false} className="flex items-center gap-2" aria-label="Dashboard filter">
            {dashboard !== "helpdesk" ? <input type="hidden" name="dashboard" value={dashboard} /> : null}
            <div className="inline-flex h-10 divide-x divide-sd-border rounded-[0.75rem] bg-white shadow-card">
              <span className="relative flex items-center">
                <MapPin className="pointer-events-none absolute left-2.5 h-4 w-4 text-indigo-500" aria-hidden />
                <AutoSubmitSelect name="site" aria-label="Site" defaultValue={siteId} className={filterSelect}>
                  <option value="">All sites</option>
                  {sites.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </AutoSubmitSelect>
                {caret}
              </span>
              {def.group ? (
                <span className="relative flex items-center">
                  <Users className="pointer-events-none absolute left-2.5 h-4 w-4 text-indigo-500" aria-hidden />
                  <AutoSubmitSelect name="group" aria-label="Group" defaultValue={groupId} className={filterSelect}>
                    <option value="">All groups</option>
                    <option value="none">No group</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </AutoSubmitSelect>
                  {caret}
                </span>
              ) : null}
              {siteId || groupId ? (
                <Link href={dashboard === "helpdesk" ? "/" : `/?dashboard=${dashboard}`} className="flex items-center px-2.5 text-[0.8125rem] font-medium text-indigo-700 hover:underline">
                  Clear
                </Link>
              ) : null}
            </div>
            <noscript>
              <button type="submit" className="inline-flex h-8 items-center rounded-md border border-sd-input bg-white px-2.5 text-[0.8125rem] text-sd-text hover:bg-slate-50">
                Show
              </button>
            </noscript>
          </Form>
          {arranging ? null : (
            <Link
              href={hrefOf(dashboard, { arrange: "1" })}
              aria-label="Arrange widgets"
              title="Arrange widgets"
              className="inline-flex h-10 w-10 items-center justify-center rounded-[0.75rem] bg-white text-sd-muted shadow-card hover:text-indigo-700"
            >
              <LayoutGrid className="h-4 w-4" aria-hidden />
            </Link>
          )}
          <Link
            href={customiseHref(dashboard)}
            aria-label="Customise"
            title="Customise"
            className="inline-flex h-10 w-10 items-center justify-center rounded-[0.75rem] bg-white text-sd-muted shadow-card hover:text-indigo-700"
          >
            <Settings className="h-4 w-4" aria-hidden />
          </Link>
          {dashboard === "helpdesk" || can(user, newRecord.module, "create") ? (
            <ButtonLink href={newRecord.href}>
              <Plus className="h-4 w-4" aria-hidden />
              {newRecord.label}
            </ButtonLink>
          ) : null}
        </div>
      </div>
      {body}
    </div>
  );
}
