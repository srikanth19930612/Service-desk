// The Home dashboards (Helpdesk, Problems, Changes, Assets, Projects), their widgets and each
// person's layout of each (which widgets, in what order, how wide). Pure: no database access, so
// the page, the save action and the tests share it.

export type WidgetSize = "half" | "full";

type WidgetDef = { key: string; label: string; description: string; size: WidgetSize };

/** The Helpdesk dashboard's widgets (requests), as before Phase 367. */
export const WIDGETS = [
  { key: "tiles", label: "My summary", description: "Counters: my open, overdue and due today, unassigned, on hold, my approvals.", size: "full" },
  { key: "by-technician", label: "Open requests by technician", description: "Open and overdue requests for each technician.", size: "half" },
  { key: "by-priority", label: "Open requests by priority", description: "Bars of open requests per priority.", size: "half" },
  { key: "due-soon", label: "Due in the next 4 hours", description: "Requests about to miss their target.", size: "half" },
  { key: "overdue", label: "Overdue", description: "Requests past their target.", size: "half" },
  { key: "reminders", label: "My reminders", description: "Your next reminders, with links to tasks, the scheduler and your timesheet.", size: "half" },
  { key: "by-mode", label: "Open requests by mode", description: "How open requests came in (email, portal, phone…).", size: "half" },
  { key: "received", label: "Requests received in the last 20 days", description: "New requests per day.", size: "half" },
  { key: "trend", label: "Requests last week", description: "Requests received, completed and overdue per day; switch to this week, this month or last month.", size: "half" },
  { key: "approaching-sla", label: "Requests approaching SLA violation", description: "Open requests due within 60, 60–120 and 120–180 minutes.", size: "half" },
  { key: "sla-violated", label: "SLA violated requests", description: "Open requests past their resolution target, against all open requests.", size: "half" },
  { key: "unassigned-open", label: "Unassigned and open requests", description: "Open requests with no technician, against all open requests.", size: "half" },
  { key: "unassigned", label: "Unassigned requests", description: "The oldest open requests with no technician.", size: "half" },
  { key: "my-tasks", label: "My open tasks", description: "Tasks and activities you own, soonest due first.", size: "half" },
  { key: "itsm", label: "Problems and changes", description: "Open and unassigned problems, changes waiting for CAB and starting this week.", size: "half" },
  { key: "sla-by-technician", label: "SLA violations by technician", description: "Requests raised in the last 30 days that missed their resolution or response target, per technician.", size: "half" },
  { key: "completed", label: "Requests completed in the last 20 days", description: "Requests resolved or closed per day.", size: "half" },
  { key: "online", label: "Online technicians", description: "Technicians signed in and active in the last few minutes, and who is away.", size: "half" },
] as const satisfies readonly WidgetDef[];

/** Phase 367: the Problems dashboard, after the reference's (its "Services affected vs status" has no field here). */
export const PROBLEM_WIDGETS = [
  { key: "prb-overview", label: "Problems overview", description: "Problems in each status, and the unassigned ones.", size: "full" },
  { key: "prb-by-category", label: "Open problems by category", description: "Open problems per category.", size: "half" },
  { key: "prb-by-impact", label: "Open problems by impact", description: "Open problems per impact.", size: "half" },
  { key: "prb-by-urgency", label: "Open problems by urgency", description: "Open problems per urgency.", size: "half" },
  { key: "prb-by-priority", label: "Open problems by priority", description: "Open problems per priority.", size: "half" },
  { key: "prb-no-update", label: "Problems without update", description: "Open problems not updated in the last 7 days.", size: "half" },
  { key: "prb-by-closure", label: "Closed problems by closure code", description: "Completed problems per closure code.", size: "half" },
  { key: "prb-by-technician", label: "Open problems by technician", description: "Open problems per technician.", size: "half" },
] as const satisfies readonly WidgetDef[];

/** Phase 367: the Changes dashboard, after the reference's. */
export const CHANGE_WIDGETS = [
  { key: "chg-overview", label: "Changes overview", description: "Open, waiting for CAB, approved and not approved, scheduled this week.", size: "full" },
  { key: "chg-by-impact", label: "Open changes by impact", description: "Open changes per impact.", size: "half" },
  { key: "chg-by-priority", label: "Open changes by priority", description: "Open changes per priority.", size: "half" },
  { key: "chg-by-category", label: "Open changes by category", description: "Open changes per category.", size: "half" },
  { key: "chg-by-type", label: "Open changes by type", description: "Open changes per change type.", size: "half" },
  { key: "chg-approval-by-type", label: "Approved and not approved changes by type", description: "Open changes per change type, approved against not approved.", size: "half" },
  { key: "chg-by-stage", label: "Open changes by stage", description: "Open changes in each stage.", size: "half" },
  { key: "chg-upcoming", label: "Changes scheduled in the next 7 days", description: "Open changes whose scheduled start is in the next week.", size: "half" },
] as const satisfies readonly WidgetDef[];

/** Phase 367: the Assets dashboard, after the reference's. */
export const ASSET_WIDGETS = [
  { key: "ast-overview", label: "Assets overview", description: "Total assets, IT and non-IT, in use, in store and on loan.", size: "full" },
  { key: "ast-by-site", label: "Assets by site", description: "Assets per site.", size: "half" },
  { key: "ast-by-state", label: "Assets by state", description: "Assets per state (in use, in store…).", size: "half" },
  { key: "ast-by-type", label: "Assets by product type", description: "Assets per product type.", size: "half" },
  { key: "ast-warranty", label: "Warranty ending in 60 days", description: "Assets whose warranty ends soon.", size: "half" },
] as const satisfies readonly WidgetDef[];

/** Phase 367: the Projects dashboard, after the reference's. */
export const PROJECT_WIDGETS = [
  { key: "prj-overview", label: "Projects overview", description: "Pending, open, on hold, past their end date and completed projects.", size: "full" },
  { key: "prj-by-type", label: "Pending projects by type", description: "Projects still going per project type.", size: "half" },
  { key: "prj-by-status", label: "Projects by status", description: "Projects per status.", size: "half" },
  { key: "prj-by-priority", label: "Pending projects by priority", description: "Projects still going per priority.", size: "half" },
  { key: "prj-over-estimate", label: "Projects over their estimate", description: "Projects whose time logged or cost is over the estimate.", size: "half" },
] as const satisfies readonly WidgetDef[];

export type HelpdeskWidgetKey = (typeof WIDGETS)[number]["key"];
export type WidgetKey =
  | HelpdeskWidgetKey
  | (typeof PROBLEM_WIDGETS)[number]["key"]
  | (typeof CHANGE_WIDGETS)[number]["key"]
  | (typeof ASSET_WIDGETS)[number]["key"]
  | (typeof PROJECT_WIDGETS)[number]["key"];
export type LayoutItem = { key: WidgetKey; size: WidgetSize };

/** The reference's Helpdesk dashboard in its order, then the counters. */
export const DEFAULT_LAYOUT: LayoutItem[] = [
  { key: "by-technician", size: "half" },
  { key: "by-mode", size: "half" },
  { key: "trend", size: "half" },
  { key: "sla-by-technician", size: "half" },
  { key: "approaching-sla", size: "half" },
  { key: "sla-violated", size: "half" },
  { key: "unassigned-open", size: "half" },
  { key: "by-priority", size: "half" },
  { key: "received", size: "half" },
  { key: "completed", size: "half" },
  { key: "tiles", size: "full" },
];

const all = (list: readonly WidgetDef[], except: string[] = []): LayoutItem[] => list.filter((w) => !except.includes(w.key)).map((w) => ({ key: w.key as WidgetKey, size: w.size }));

/**
 * The dashboards, in the switcher's order. `module` is the permission module whose view scope the
 * dashboard needs (no scope: not listed); `group` says whether the group filter applies (assets and
 * projects have no technician group).
 */
export const DASHBOARDS = {
  helpdesk: { label: "Helpdesk", module: "requests", group: true, widgets: WIDGETS as readonly WidgetDef[], standard: DEFAULT_LAYOUT },
  problems: { label: "Problems", module: "problems", group: true, widgets: PROBLEM_WIDGETS as readonly WidgetDef[], standard: all(PROBLEM_WIDGETS, ["prb-by-technician"]) },
  changes: { label: "Changes", module: "changes", group: true, widgets: CHANGE_WIDGETS as readonly WidgetDef[], standard: all(CHANGE_WIDGETS, ["chg-by-stage", "chg-upcoming"]) },
  assets: { label: "Assets", module: "assets", group: false, widgets: ASSET_WIDGETS as readonly WidgetDef[], standard: all(ASSET_WIDGETS, ["ast-warranty"]) },
  projects: { label: "Projects", module: "projects", group: false, widgets: PROJECT_WIDGETS as readonly WidgetDef[], standard: all(PROJECT_WIDGETS) },
} as const;
export type DashboardKey = keyof typeof DASHBOARDS;
export const DASHBOARD_KEYS = Object.keys(DASHBOARDS) as DashboardKey[];
export const isDashboardKey = (v: unknown): v is DashboardKey => typeof v === "string" && Object.hasOwn(DASHBOARDS, v);

/** The widget definitions of one dashboard. */
export const widgetsOf = (dashboard: DashboardKey) => DASHBOARDS[dashboard].widgets;

/**
 * Each dashboard's stored layout from `User.dashboardLayout`. Before Phase 367 it held the
 * Helpdesk layout as a list; since then an object keyed by dashboard. Anything else reads as none.
 */
export function storedLayouts(json: unknown): Partial<Record<DashboardKey, unknown>> {
  if (Array.isArray(json)) return { helpdesk: json };
  if (!json || typeof json !== "object") return {};
  const out: Partial<Record<DashboardKey, unknown>> = {};
  for (const k of DASHBOARD_KEYS) if (Object.hasOwn(json, k)) out[k] = (json as Record<string, unknown>)[k];
  return out;
}

/** One dashboard's stored layout, keeping its known widgets once each; null when there is none to use. */
export function ownLayout(json: unknown, dashboard: DashboardKey = "helpdesk"): LayoutItem[] | null {
  const list = storedLayouts(json)[dashboard];
  if (!Array.isArray(list)) return null;
  const keys = new Set<string>(widgetsOf(dashboard).map((w) => w.key));
  const seen = new Set<string>();
  const out: LayoutItem[] = [];
  for (const item of list) {
    const key = item && typeof item.key === "string" ? item.key : "";
    if (!keys.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({ key: key as WidgetKey, size: item.size === "full" ? "full" : "half" });
  }
  return out.length ? out : null;
}

/** A dashboard's layout: the person's own, else the standard one. */
export function parseLayout(json: unknown, dashboard: DashboardKey = "helpdesk"): LayoutItem[] {
  return ownLayout(json, dashboard) ?? DASHBOARDS[dashboard].standard;
}

/** The stored value with one dashboard's layout replaced (null: removed), the others kept. */
export function withLayout(json: unknown, dashboard: DashboardKey, layout: LayoutItem[] | null): Record<string, LayoutItem[]> {
  const out: Record<string, LayoutItem[]> = {};
  for (const k of DASHBOARD_KEYS) {
    if (k === dashboard) continue;
    const own = ownLayout(json, k);
    if (own) out[k] = own;
  }
  if (layout) out[dashboard] = layout;
  return out;
}

/**
 * Phase 368: a layout arranged on the dashboard, sent as JSON ([{ key, size }]): unknown and
 * repeated widgets dropped as in a stored layout; null when unreadable or left with none.
 */
export function layoutFromJson(raw: string, dashboard: DashboardKey): LayoutItem[] | null {
  if (raw.length > 10_000) return null;
  try {
    return ownLayout({ [dashboard]: JSON.parse(raw) }, dashboard);
  } catch {
    return null;
  }
}

/**
 * The layout from the Customise form: for each widget, "show_<key>" (checkbox), "order_<key>"
 * (a number: since Phase 368 the place it is listed in, not typed) and "size_<key>". Widgets are sorted by order, then by their place in the list.
 */
export function layoutFromForm(get: (name: string) => string | null, dashboard: DashboardKey = "helpdesk"): LayoutItem[] {
  return widgetsOf(dashboard)
    .map((w, i) => ({ w, i, order: Number(get(`order_${w.key}`)) }))
    .filter(({ w }) => get(`show_${w.key}`) === "on")
    .sort((a, b) => (Number.isFinite(a.order) ? a.order : 999) - (Number.isFinite(b.order) ? b.order : 999) || a.i - b.i)
    .map(({ w }) => ({ key: w.key as WidgetKey, size: get(`size_${w.key}`) === "full" ? "full" : "half" }));
}
