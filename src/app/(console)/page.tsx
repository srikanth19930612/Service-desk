import { DateTime } from "luxon";
import { CalendarDays, ChevronDown, X, Copy, GitCompare, LayoutGrid, MapPin, Monitor, Pencil, Pin, Plus, Settings, Star, Users } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { HomeTabs } from "@/components/home-tabs";
import { AutoSubmitSelect } from "@/components/screens-client";
import { ButtonLink, cx, menuItem, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { DASHBOARD_KEYS, DASHBOARDS, drawnSizes, GRID_CLASS, isDashboardKey, newWidgets, sizesFor, SPAN_CLASS, type DashboardKey } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import { appTimeZone } from "@/lib/time";
import { layoutFor } from "@/lib/dashboard-defaults";
import { wallHref } from "@/lib/wall";
import { dashboardFor, visibleDashboards } from "@/lib/dashboards/custom";
import { arrangeItems, builtInWidgets, customIdOf, customKey } from "@/lib/dashboards/instances";
import { reportsFor } from "@/lib/dashboards/reports";
import { arrangeCustomDashboardAction } from "./dashboard/custom/actions";
import { COMPARES, dashboardRange, MAX_CUSTOM_DAYS, RANGES } from "@/lib/dashboards/range";
import { crossFiltersIn } from "@/lib/dashboards/cross-filter";
import { LiveRefresh } from "./dashboard-live";
import { customNodes } from "./custom-dashboard-nodes";
import { DrillDown } from "./dashboard-drill";
import { lookClasses } from "@/lib/dashboards/look";
import { isMark, MAX_MARKED, marksOf, stillVisible } from "@/lib/dashboards/marks";
import { markDashboardAction } from "./dashboard/mark-actions";
import { arrangeDashboardAction, newWidgetsAction } from "./dashboard/arrange-actions";
import { dashboardScopes, widgetNodes } from "./dashboard-nodes";
import { DashboardArranger } from "./dashboard-arranger";
import { customiseHref, editDashboardHref, type FrameTarget } from "./dashboard-charts";

/**
 * Where each dashboard's New button goes, and the module whose create right it needs. Phase 394: none
 * on the helpdesk's, whose request the menu's Raise a request and the top bar's New already start.
 */
const NEW_RECORD: Partial<Record<DashboardKey, { href: string; module: string; label: string }>> = {
  problems: { href: "/problems/new", module: "problems", label: "New problem" },
  changes: { href: "/changes/new", module: "changes", label: "New change" },
  assets: { href: "/assets/new", module: "assets", label: "New asset" },
  projects: { href: "/projects/new", module: "projects", label: "New project" },
  releases: { href: "/releases/new", module: "releases", label: "New release" },
  software: { href: "/assets/software/licenses/new", module: "assets", label: "New licence" },
  cmdb: { href: "/cmdb/new", module: "assets", label: "New CI" },
  purchases: { href: "/purchases/new", module: "purchases", label: "New purchase order" },
  contracts: { href: "/contracts/new", module: "contracts", label: "New contract" },
};

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const sp = await searchParams;
  // Phase 367: the dashboards the person may see: each needs the view scope of its module.
  const scopes = dashboardScopes(user);
  const available = DASHBOARD_KEYS.filter((k) => scopes[DASHBOARDS[k].module]);
  // Phase 374: custom dashboards the person may see; "d:<id>" names one. One they may not see
  // (or that does not exist) reads like an unknown dashboard.
  const [customs, custom] = await Promise.all([visibleDashboards(user), customIdOf(sp.dashboard) ? dashboardFor(user, customIdOf(sp.dashboard)!) : null]);
  if (!available.length && !custom) {
    return <PageHeader title={`Welcome, ${user.name}`} description="You do not have access to any dashboard." />;
  }
  const dashboard: DashboardKey = isDashboardKey(sp.dashboard) && available.includes(sp.dashboard) ? sp.dashboard : (available[0] ?? "helpdesk");
  const def = DASHBOARDS[dashboard];
  /** The dashboard shown: a built-in one, or a custom one. */
  const current: FrameTarget = custom ? customKey(custom.id) : dashboard;
  const label = custom ? custom.name : `${def.label} dashboard`;
  // Phase 373: software compliance counts across every site, so its dashboard has no site filter.
  // A custom dashboard has both filters; each widget uses those its own dashboard has.
  const siteId = (custom || def.site) && typeof sp.site === "string" ? sp.site : "";
  // Assets and projects have no technician group: their dashboards leave the group filter out.
  const groupId = (custom || def.group) && typeof sp.group === "string" ? sp.group : "";
  const [row, sites, groups] = await Promise.all([
    db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true, dashboardMarks: true } }),
    db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    custom || def.group ? db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
  ]);
  // Phase 369: the person's own layout, else the standard one an administrator set for them.
  const { layout } = await layoutFor(user, row?.dashboardLayout, dashboard);
  const fresh = newWidgets(row?.dashboardLayout, dashboard);
  /** The address of a dashboard with the current filters (the group only where it applies). */
  const hrefOf = (k: DashboardKey, extra: Record<string, string> = {}) => {
    const q = new URLSearchParams({ ...(k === "helpdesk" ? {} : { dashboard: k }), ...(siteId && DASHBOARDS[k].site ? { site: siteId } : {}), ...(groupId && DASHBOARDS[k].group ? { group: groupId } : {}), ...extra });
    const s = q.toString();
    return s ? `/?${s}` : "/";
  };
  /** Phase 374: a custom dashboard's address with the current filters. */
  const customHref = (id: string) => `/?${new URLSearchParams({ dashboard: customKey(id), ...(siteId ? { site: siteId } : {}), ...(groupId ? { group: groupId } : {}) })}`;

  // Phase 379: the person's favourite and pinned dashboards they may still see, in their order.
  const visibleRefs = new Set<string>([...available, ...customs.map((d) => customKey(d.id))]);
  const marks = marksOf(row?.dashboardMarks);
  const favourites = stillVisible(marks.favourites, visibleRefs);
  const pinned = stillVisible(marks.pinned, visibleRefs);
  const customNames = new Map<string, string>(customs.map((d) => [customKey(d.id), d.name]));
  const refName = (r: string) => customNames.get(r) ?? DASHBOARDS[r as DashboardKey]?.label ?? r;
  const refHref = (r: string) => (customIdOf(r) ? customHref(customIdOf(r)!) : hrefOf(r as DashboardKey));
  const here = custom ? customHref(custom.id) : hrefOf(dashboard);
  /** A star or pin on the current dashboard: a button that adds it to the list or takes it off. */
  const markButton = (mark: "favourites" | "pinned") => {
    const on = (mark === "favourites" ? favourites : pinned).includes(current);
    const Icon = mark === "favourites" ? Star : Pin;
    return (
      <form action={markDashboardAction} className="inline-flex">
        <input type="hidden" name="mark" value={mark} />
        <input type="hidden" name="ref" value={current} />
        <input type="hidden" name="back" value={here} />
        <button
          type="submit"
          aria-pressed={on}
          aria-label={mark === "favourites" ? "Favourite dashboard" : "Pin dashboard to the toolbar"}
          title={
            mark === "favourites"
              ? on
                ? "Remove from favourites"
                : "Add to favourites: listed first when switching dashboards"
              : on
                ? "Unpin from the toolbar"
                : "Pin to the toolbar: a link above the widgets"
          }
          className="inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-white hover:text-indigo-700"
        >
          <Icon className={cx("h-3.5 w-3.5", on && (mark === "favourites" ? "fill-amber-400 text-amber-500" : "fill-indigo-500 text-indigo-600"))} aria-hidden />
        </button>
      </form>
    );
  };

  // Phase 385: the period of the key numbers and what they are compared with (period, start,
  // end, compare in the address); the controls show only where the key numbers are.
  const range = dashboardRange(sp, new Date(), appTimeZone());
  // Phase 386: a priority or technician set from a number's pop-up, on Helpdesk numbers only.
  const cross = custom || dashboard === "helpdesk" ? crossFiltersIn(sp) : {};
  const [crossPriority, crossTechnician] = await Promise.all([
    cross.priority && cross.priority !== "none" ? db.priority.findUnique({ where: { id: cross.priority }, select: { name: true } }) : null,
    cross.technician && cross.technician !== "none" ? db.user.findUnique({ where: { id: cross.technician }, select: { name: true } }) : null,
  ]);
  const chips = [
    ...(cross.priority ? [{ key: "priority", label: `Priority: ${cross.priority === "none" ? "Not set" : (crossPriority?.name ?? "Unknown")}` }] : []),
    ...(cross.technician ? [{ key: "technician", label: `Technician: ${cross.technician === "none" ? "Unassigned" : (crossTechnician?.name ?? "Unknown")}` }] : []),
  ];
  /** Home's current address without one of its parameters (a chip's ×). */
  const without = (key: string) => {
    const q = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" && k !== key ? [[k, v]] : [])));
    const s = q.toString();
    return s ? `/?${s}` : "/";
  };
  const hasKeyNumbers = custom ? builtInWidgets(custom.widgets).some((w) => w.key === "kpis") : dashboard === "helpdesk" && layout.some((w) => w.key === "kpis");
  // Every widget's content.
  const nodeOf = await widgetNodes(user, dashboard, { siteId, groupId, trend: sp.trend, heat: sp.heat, range, cross });
  const customNodeOf = custom ? await customNodes(user, custom.widgets, { siteId, groupId, trend: sp.trend, heat: sp.heat, range, cross, frame: current }) : null;
  // Phase 368: arranging on the dashboard itself. Every widget it offers is drawn, so one added
  // back shows as it will look. Phase 391: the owner arranges a custom dashboard with widgets the
  // same way, each widget by its id (anyone else sees the dashboard as it is).
  const customArrangeable = !!custom?.mine && custom.widgets.length > 0;
  const arranging = sp.arrange === "1" && (!custom || customArrangeable);
  const labelOf = new Map<string, string>(def.widgets.map((w) => [w.key, w.label]));
  const customItems = arranging && custom ? arrangeItems(custom.widgets, new Map((await reportsFor(user)).map((r) => [r.id, r.name]))) : [];
  const body = arranging ? (
    <>
      {sp.error === "empty" ? (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          Keep at least one widget on the dashboard.
        </p>
      ) : null}
      {custom ? (
        <div className={lookClasses(custom.width, custom.background)}>
          <DashboardArranger
            title={`Arrange ${custom.name}`}
            layout={customItems}
            widgets={customItems}
            nodes={Object.fromEntries(custom.widgets.map((w) => [w.id, customNodeOf!(w)]))}
            action={arrangeCustomDashboardAction}
            hidden={{ id: custom.id, known: custom.widgets.map((w) => w.id).join(","), site: siteId, group: groupId }}
            cancelHref={customHref(custom.id)}
          />
        </div>
      ) : (
        <DashboardArranger
          title={`Arrange your ${def.label} dashboard`}
          layout={layout.map((w) => ({ key: w.key, label: labelOf.get(w.key) ?? w.key, size: w.size, sizes: sizesFor(w.key) }))}
          widgets={def.widgets.map((w) => ({ key: w.key, label: w.label, size: w.size, sizes: sizesFor(w.key) }))}
          nodes={Object.fromEntries(def.widgets.map((w) => [w.key, nodeOf(w.key)]))}
          action={arrangeDashboardAction}
          hidden={{ dashboard, site: siteId, group: groupId }}
          cancelHref={hrefOf(dashboard)}
        />
      )}
    </>
  ) : custom ? (
    custom.widgets.length ? (
      // Phase 378: the dashboard's own width and background.
      <div className={cx(GRID_CLASS, lookClasses(custom.width, custom.background))} data-look={`${custom.width} ${custom.background}`}>
        {custom.widgets.map((w, i, all) => (
          <div key={w.id} className={SPAN_CLASS[drawnSizes(all.map((x) => x.size))[i]]}>
            {customNodeOf!(w)}
          </div>
        ))}
      </div>
    ) : (
      <p className="rounded-xl bg-white px-5 py-8 text-center text-sm text-sd-muted shadow-card">
        This dashboard has no widgets yet.{" "}
        {custom.mine ? (
          <Link href={editDashboardHref(current as `d:${string}`)} className="font-medium text-indigo-700 hover:underline">
            Add widgets
          </Link>
        ) : null}
      </p>
    )
  ) : (
    <>
      {/* Phase 425: a layout the person saved hides widgets added since; say so once. */}
      {fresh.length ? (
        <form action={newWidgetsAction} data-new-widgets className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-white px-4 py-2.5 text-sm text-sd-text shadow-card">
          <input type="hidden" name="dashboard" value={dashboard} />
          <input type="hidden" name="site" value={siteId} />
          <input type="hidden" name="group" value={groupId} />
          <p className="min-w-0 flex-1">
            <span className="font-medium text-sd-title">{fresh.length === 1 ? "A new widget is available" : `${fresh.length} new widgets are available`}:</span> {fresh.map((w) => w.label).join(", ")}. Your own layout does not show {fresh.length === 1 ? "it" : "them"} yet.
          </p>
          <button name="answer" value="add" className="h-8 rounded-md bg-indigo-600 px-3 text-[0.8125rem] font-medium text-white hover:bg-indigo-700">
            {fresh.length === 1 ? "Add it" : "Add them"}
          </button>
          <button name="answer" value="skip" className="h-8 rounded-md border border-sd-input bg-white px-3 text-[0.8125rem] font-medium text-sd-text hover:bg-slate-50">
            Not now
          </button>
        </form>
      ) : null}
      <div className={GRID_CLASS}>
        {layout.map((w, i, all) => (
          <div key={w.key} className={SPAN_CLASS[drawnSizes(all.map((x) => x.size))[i]]}>
            {nodeOf(w.key)}
          </div>
        ))}
      </div>
    </>
  );

  // One segment of the joined Site / Group filter: an icon inside a borderless select, with a
  // caret drawn after it. The outline gives way to an indigo border for keyboard focus.
  const filterSelect =
    "h-full min-w-0 cursor-pointer appearance-none truncate rounded-[0.75rem] border border-transparent bg-transparent pl-8 pr-8 text-[0.8125rem] font-semibold text-sd-text w-full focus:outline-none focus-visible:border-indigo-500";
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
            <span className="sr-only">{label}</span>
          </h1>
          <div className="flex items-center gap-1 text-[0.875rem] font-medium text-sd-muted">
            {/* Phase 367: the dashboard switcher (the reference's drop-down of dashboards). */}
            <details data-menu="dashboards" className="relative">
              <summary
                aria-label={`Dashboard: ${custom ? custom.name : def.label}. Switch dashboard`}
                className="inline-flex cursor-pointer list-none items-center gap-1 rounded-md px-1 font-semibold text-sd-text hover:bg-white hover:text-indigo-700 [&::-webkit-details-marker]:hidden"
              >
                {label}
                <ChevronDown className="h-3.5 w-3.5" aria-hidden />
              </summary>
              <div className="absolute left-0 top-full z-30 mt-1 max-h-[70vh] w-60 overflow-y-auto rounded-[0.875rem] border border-sd-border bg-white p-1.5 shadow-pop">
                {/* Phase 379: starred dashboards first. */}
                {favourites.length ? (
                  <div role="group" aria-label="Favourite dashboards" className="mb-1 border-b border-sd-border pb-1">
                    <p className="px-2 py-1 text-[0.75rem] font-semibold uppercase tracking-wide text-sd-muted">Favourites</p>
                    {favourites.map((r) => (
                      <Link key={r} href={refHref(r)} aria-current={r === current ? "page" : undefined} className={cx(menuItem, "flex items-center gap-1.5", r === current && "font-medium text-indigo-700")}>
                        <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-500" aria-hidden />
                        {refName(r)}
                      </Link>
                    ))}
                  </div>
                ) : null}
                {available.map((k) => (
                  <Link key={k} href={hrefOf(k)} aria-current={!custom && k === dashboard ? "page" : undefined} className={cx(menuItem, !custom && k === dashboard && "font-medium text-indigo-700")}>
                    {DASHBOARDS[k].label}
                  </Link>
                ))}
                {/* Phase 374: custom dashboards: the person's own first, then those shared with them. */}
                {customs.length ? (
                  <div role="group" aria-label="Custom dashboards" className="mt-1 border-t border-sd-border pt-1">
                    <p className="px-2 py-1 text-[0.75rem] font-semibold uppercase tracking-wide text-sd-muted">Custom dashboards</p>
                    {customs.map((d) => (
                      <Link key={d.id} href={customHref(d.id)} aria-current={custom?.id === d.id ? "page" : undefined} className={cx(menuItem, custom?.id === d.id && "font-medium text-indigo-700")}>
                        {d.name}
                        {d.mine ? null : <span className="block text-[0.75rem] font-normal text-sd-muted">{d.ownerName}</span>}
                      </Link>
                    ))}
                  </div>
                ) : null}
                {user.userType === "TECHNICIAN" ? (
                  <div className="mt-1 border-t border-sd-border pt-1">
                    <Link href="/dashboard/custom/new" className={menuItem}>
                      New dashboard
                    </Link>
                    <Link href={`/dashboard/custom/new?from=${encodeURIComponent(current)}`} className={menuItem}>
                      Copy this dashboard
                    </Link>
                  </div>
                ) : null}
              </div>
            </details>
            {arranging ? null : (
              <>
                {markButton("favourites")}
                {markButton("pinned")}
              </>
            )}
            <span aria-hidden>·</span>
            <span>{now.toFormat("cccc d LLLL")}</span>
          </div>
        </div>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <Form action="/" prefetch={false} className="flex min-w-0 max-w-full items-center gap-2 max-sm:w-full" aria-label="Dashboard filter">
            {current !== "helpdesk" ? <input type="hidden" name="dashboard" value={current} /> : null}
            {/* One bar of choices, narrower than its names when the page is; on a phone, two beside each other. */}
            <div className="inline-flex h-10 min-w-0 max-w-full divide-x divide-sd-border rounded-[0.75rem] bg-white shadow-card max-sm:grid max-sm:h-auto max-sm:w-full max-sm:grid-cols-2 max-sm:divide-x-0">
              {custom || def.site ? (
                <span className="relative flex min-w-0 items-center max-sm:h-10">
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
              ) : null}
              {custom || def.group ? (
                <span className="relative flex min-w-0 items-center max-sm:h-10">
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
              {hasKeyNumbers ? (
                <>
                  <span className="relative flex min-w-0 items-center max-sm:h-10">
                    <CalendarDays className="pointer-events-none absolute left-2.5 h-4 w-4 text-indigo-500" aria-hidden />
                    <AutoSubmitSelect name="period" aria-label="Period" defaultValue={range.range === "custom" ? "custom" : range.range} className={filterSelect}>
                      {(Object.keys(RANGES) as (keyof typeof RANGES)[])
                        .filter((k) => k !== "custom" || range.range === "custom")
                        .map((k) => (
                          <option key={k} value={k}>
                            {k === "custom" ? range.label : k === "last-month" && range.range === "last-month" ? range.label : RANGES[k]}
                          </option>
                        ))}
                    </AutoSubmitSelect>
                    {caret}
                  </span>
                  <span className="relative flex min-w-0 items-center max-sm:h-10">
                    <GitCompare className="pointer-events-none absolute left-2.5 h-4 w-4 text-indigo-500" aria-hidden />
                    <AutoSubmitSelect name="compare" aria-label="Compare with" defaultValue={range.compare} className={filterSelect}>
                      {(Object.keys(COMPARES) as (keyof typeof COMPARES)[]).map((k) => (
                        <option key={k} value={k}>
                          {k === "previous" ? "Against the period before" : k === "year" ? "Against last year" : COMPARES[k]}
                        </option>
                      ))}
                    </AutoSubmitSelect>
                    {caret}
                  </span>
                  {range.range === "custom" ? (
                    <>
                      <input type="hidden" name="start" value={range.params.start} />
                      <input type="hidden" name="end" value={range.params.end} />
                    </>
                  ) : null}
                  {Object.entries(cross).map(([k, v]) => (
                    <input key={k} type="hidden" name={k} value={v} />
                  ))}
                </>
              ) : null}
              {siteId || groupId ? (
                <Link href={current === "helpdesk" ? "/" : `/?dashboard=${current}`} className="flex items-center px-2.5 text-[0.8125rem] font-medium text-indigo-700 hover:underline">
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
          {hasKeyNumbers ? (
            <details data-menu="custom-dates" className="relative">
              <summary className="inline-flex h-10 cursor-pointer list-none items-center gap-1.5 rounded-[0.75rem] bg-white px-3 text-[0.8125rem] font-semibold text-sd-text shadow-card hover:text-indigo-700 [&::-webkit-details-marker]:hidden">
                Custom dates
              </summary>
              <Form action="/" prefetch={false} aria-label="Custom dates" className="absolute right-0 top-full z-30 mt-1 w-72 space-y-3 rounded-[0.875rem] border border-sd-border bg-white p-4 shadow-pop">
                {current !== "helpdesk" ? <input type="hidden" name="dashboard" value={current} /> : null}
                {siteId ? <input type="hidden" name="site" value={siteId} /> : null}
                {groupId ? <input type="hidden" name="group" value={groupId} /> : null}
                {range.compare !== "previous" ? <input type="hidden" name="compare" value={range.compare} /> : null}
                {Object.entries(cross).map(([k, v]) => (
                  <input key={k} type="hidden" name={k} value={v} />
                ))}
                <input type="hidden" name="period" value="custom" />
                <label className="block text-[0.8125rem] text-sd-muted">
                  <span className="mb-1 block font-medium text-sd-text">From</span>
                  <input type="date" name="start" required defaultValue={range.from} max={now.toISODate()!} className="h-9 w-full rounded-md border border-sd-input bg-white px-2 text-sm text-sd-text" />
                </label>
                <label className="block text-[0.8125rem] text-sd-muted">
                  <span className="mb-1 block font-medium text-sd-text">To</span>
                  <input type="date" name="end" required defaultValue={range.to} className="h-9 w-full rounded-md border border-sd-input bg-white px-2 text-sm text-sd-text" />
                </label>
                <p className="text-[0.75rem] text-sd-muted">Both days included, up to {MAX_CUSTOM_DAYS} days.</p>
                <button type="submit" className="inline-flex h-9 items-center rounded-[0.75rem] bg-indigo-600 px-4 text-[0.8125rem] font-bold text-white hover:bg-indigo-700">
                  Show these dates
                </button>
              </Form>
            </details>
          ) : null}
          {arranging ? null : (
            <Link
              href={wallHref(current, { site: siteId, group: groupId })}
              aria-label="Wall screen"
              title="Wall screen: full screen for a team TV, refreshed on its own"
              className="inline-flex h-10 w-10 items-center justify-center rounded-[0.75rem] bg-white text-sd-muted shadow-card hover:text-indigo-700"
            >
              <Monitor className="h-4 w-4" aria-hidden />
            </Link>
          )}
          {arranging || (custom && !customArrangeable) ? null : (
            <Link
              href={custom ? `${customHref(custom.id)}&arrange=1` : hrefOf(dashboard, { arrange: "1" })}
              aria-label="Arrange widgets"
              title="Arrange widgets"
              className="inline-flex h-10 w-10 items-center justify-center rounded-[0.75rem] bg-white text-sd-muted shadow-card hover:text-indigo-700"
            >
              <LayoutGrid className="h-4 w-4" aria-hidden />
            </Link>
          )}
          {custom ? (
            // Phase 374: the owner edits a custom dashboard; anyone else may copy it.
            <Link
              href={editDashboardHref(current as `d:${string}`)}
              aria-label={custom.mine ? "Edit dashboard" : "Copy dashboard"}
              title={custom.mine ? "Edit dashboard" : `Copy dashboard (made by ${custom.ownerName})`}
              className="inline-flex h-10 w-10 items-center justify-center rounded-[0.75rem] bg-white text-sd-muted shadow-card hover:text-indigo-700"
            >
              {custom.mine ? <Pencil className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            </Link>
          ) : (
            <Link
              href={customiseHref(dashboard)}
              aria-label="Customise"
              title="Customise"
              className="inline-flex h-10 w-10 items-center justify-center rounded-[0.75rem] bg-white text-sd-muted shadow-card hover:text-indigo-700"
            >
              <Settings className="h-4 w-4" aria-hidden />
            </Link>
          )}
          {custom || !newRecord ? null : can(user, newRecord.module, "create") ? (
            <ButtonLink href={newRecord.href}>
              <Plus className="h-4 w-4" aria-hidden />
              {newRecord.label}
            </ButtonLink>
          ) : null}
        </div>
      </div>
      {isMark(sp.full) ? (
        <p role="alert" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          You can keep at most {MAX_MARKED} {sp.full === "favourites" ? "favourite" : "pinned"} dashboards. Take one off first.
        </p>
      ) : null}
      {/* Phase 379: pinned dashboards, as links on the toolbar. */}
      {pinned.length && !arranging ? (
        <nav aria-label="Pinned dashboards" className="mb-4 flex flex-wrap gap-2">
          {pinned.map((r) => (
            <Link
              key={r}
              href={refHref(r)}
              aria-current={r === current ? "page" : undefined}
              className={cx(
                "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-semibold shadow-card",
                r === current ? "bg-indigo-600 text-white" : "bg-white text-sd-text hover:text-indigo-700",
              )}
            >
              <Pin className="h-3.5 w-3.5" aria-hidden />
              {refName(r)}
            </Link>
          ))}
        </nav>
      ) : null}
      {/* Phase 377: a number that opens the requests list opens its records in a pop-up first. */}
      {arranging ? null : (
        <div className="-mt-2 mb-4 flex flex-wrap items-center gap-2">
          {chips.length ? (
            <ul aria-label="Dashboard filtered by" className="flex flex-wrap items-center gap-2">
              {chips.map((c) => (
                <li key={c.key}>
                  <Link
                    href={without(c.key)}
                    aria-label={`Remove the filter ${c.label}`}
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-indigo-50 pl-3 pr-2 text-[0.75rem] font-semibold text-indigo-800 hover:bg-indigo-100"
                  >
                    {c.label}
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          <span className="ml-auto">
            <LiveRefresh zone={appTimeZone()} drawnAt={new Date().toISOString()} />
          </span>
        </div>
      )}
      {arranging ? body : <DrillDown>{body}</DrillDown>}
    </div>
  );
}
