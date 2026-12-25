// The dashboards (Helpdesk, Activities, Problems, Changes, Releases, Assets, Software, CMDB, Projects,
// Purchases, Contracts), their widgets and each
// person's layout of each (which widgets, in what order, how wide). Pure: no database access, so
// the page, the save action and the tests share it.

/** Phase 390: four widths on a six-column grid; layouts stored before it hold "half" or "full" and read the same. */
export const WIDGET_SIZES = ["third", "half", "twothirds", "full"] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];
export const SIZE_LABEL: Record<WidgetSize, string> = { third: "One third", half: "Half", twothirds: "Two thirds", full: "Full width" };
export const isWidgetSize = (v: unknown): v is WidgetSize => typeof v === "string" && (WIDGET_SIZES as readonly string[]).includes(v);
/** Columns of the six each width takes on a wide screen (one column below that). */
const SPAN: Record<WidgetSize, number> = { third: 2, half: 3, twothirds: 4, full: 6 };
const OF_SPAN: Record<number, WidgetSize> = { 2: "third", 3: "half", 4: "twothirds", 6: "full" };
/**
 * The dashboard grid, and each width's place in it (whole class names, so the stylesheet keeps
 * them). Each place is a container: rows of tiles inside a widget lay out by the widget's own width
 * (`@lg:`, `@3xl:`), not the screen's, so they fit at a third or half as at full width.
 */
export const GRID_CLASS = "grid gap-3 lg:grid-cols-6";
export const SPAN_CLASS: Record<WidgetSize, string> = {
  third: "@container min-w-0 lg:col-span-2",
  half: "@container min-w-0 lg:col-span-3",
  twothirds: "@container min-w-0 lg:col-span-4",
  full: "@container min-w-0 lg:col-span-6",
};

type WidgetDef = { key: string; label: string; description: string; size: WidgetSize };

/** The Helpdesk dashboard's widgets (requests), as before Phase 367. */
export const WIDGETS = [
  { key: "kpis", label: "Key numbers", description: "Received, resolved, open backlog, overdue, resolved within target and median time to resolve, against the period before, with a line for each.", size: "full" },
  { key: "insights", label: "What stands out", description: "Alert levels reached, and call-outs on what moved against the period before: overdue rising, a busy day, a heavy workload, requests waiting for a technician.", size: "full" },
  { key: "forecast", label: "Incoming requests and the next 7 days", description: "Requests received per day over the last 14 days, and those expected in the next 7 (the average of the same weekday over 4 weeks).", size: "half" },
  { key: "sla-heatmap", label: "When requests miss their target", description: "Requests raised in the last 30 days by weekday and hour: the share that missed their resolution target, or how many were raised.", size: "half" },
  { key: "workload", label: "Technician workload", description: "Open and overdue requests for each technician, against the team's average.", size: "half" },
  { key: "ageing", label: "Open requests by age", description: "Open requests by how long ago they were raised, from today to four weeks or more.", size: "half" },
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
  // Phase 406: after the reference's Helpdesk dashboard.
  { key: "inflow", label: "Request inflow", description: "Requests received in the last 24 hours, the last 7 days and the last 30 days, side by side.", size: "full" },
  { key: "by-category", label: "Open requests by category", description: "Open requests per category, the largest first.", size: "half" },
] as const satisfies readonly WidgetDef[];

/**
 * Phase 437: the Activities dashboard, after the reference's: where a technician works from. Its
 * numbers, and the requests and tasks behind them to pick up, assign and close on the spot.
 */
export const ACTIVITY_WIDGETS = [
  { key: "act-numbers", label: "Requests at a glance", description: "Open, on hold, due today and this week, unassigned, reopened and waiting for approval.", size: "full" },
  { key: "act-requests", label: "Requests to work on", description: "Open, unassigned, overdue or due today: tick requests to pick up, assign or close them.", size: "twothirds" },
  { key: "act-tasks", label: "Tasks to work on", description: "Your open tasks, those overdue or due this week, or everyone's: tick tasks to close them.", size: "third" },
  { key: "act-inflow", label: "Requests coming in", description: "Requests received in the last 24 hours, the last 7 days and the last 30 days, side by side.", size: "full" },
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

/** Phase 373: the Releases dashboard. */
export const RELEASE_WIDGETS = [
  { key: "rel-overview", label: "Releases overview", description: "Open and unassigned releases, those starting in the next 7 days or past their end, and completed in the last 30 days.", size: "full" },
  { key: "rel-by-stage", label: "Open releases by stage", description: "Open releases in each stage.", size: "half" },
  { key: "rel-by-status", label: "Open releases by status", description: "Open releases per status.", size: "half" },
  { key: "rel-by-type", label: "Open releases by type", description: "Open releases per release type.", size: "half" },
  { key: "rel-by-priority", label: "Open releases by priority", description: "Open releases per priority.", size: "half" },
  { key: "rel-by-manager", label: "Open releases by release manager", description: "Open releases per release manager.", size: "half" },
] as const satisfies readonly WidgetDef[];

/** Phase 373: the Purchases dashboard. */
export const PURCHASE_WIDGETS = [
  { key: "pur-overview", label: "Purchase orders overview", description: "Orders waiting for approval, approved, ordered, partly received, and past their required date.", size: "full" },
  { key: "pur-by-status", label: "Purchase orders by status", description: "Orders in each status.", size: "half" },
  { key: "pur-by-vendor", label: "Open purchase orders by vendor", description: "Orders still to arrive (not received, closed, cancelled or rejected), per vendor.", size: "half" },
  { key: "pur-by-cost-center", label: "Open purchase orders by cost center", description: "Open orders per cost center.", size: "half" },
  { key: "pur-expected", label: "Orders expected in the next 7 days", description: "Open orders whose expected date is this week.", size: "half" },
] as const satisfies readonly WidgetDef[];

/** Phase 373: the Contracts dashboard. */
export const CONTRACT_WIDGETS = [
  { key: "ctr-overview", label: "Contracts overview", description: "Open contracts, those expiring in 30 and 7 days, expired in the last 7 days, yet to be active, and drafts.", size: "full" },
  { key: "ctr-by-type", label: "Open contracts by type", description: "Open contracts per contract type.", size: "half" },
  { key: "ctr-by-vendor", label: "Open contracts by vendor", description: "Open contracts per vendor.", size: "half" },
  { key: "ctr-expiring", label: "Contracts expiring in the next 30 days", description: "Open contracts ending soonest.", size: "half" },
] as const satisfies readonly WidgetDef[];

/** Phase 373: the CMDB dashboard. */
export const CMDB_WIDGETS = [
  { key: "cmdb-overview", label: "CMDB overview", description: "Configuration items, those active and those at end of life.", size: "full" },
  { key: "cmdb-by-type", label: "Configuration items by type", description: "Items per CI type.", size: "half" },
  { key: "cmdb-by-state", label: "Configuration items by state", description: "Items per state.", size: "half" },
  { key: "cmdb-by-site", label: "Configuration items by site", description: "Items per site.", size: "half" },
] as const satisfies readonly WidgetDef[];

/** Phase 373: the Software dashboard (licence compliance, which counts across every site). */
export const SOFTWARE_WIDGETS = [
  { key: "sw-overview", label: "Software overview", description: "Licences, those expiring in 30 days, and titles short of licences or installed when not allowed.", size: "full" },
  { key: "sw-compliance", label: "Software titles by compliance", description: "Titles in order, with spare seats, short of seats, without a licence, or not allowed but installed.", size: "half" },
  { key: "sw-by-category", label: "Software titles by category", description: "Active software titles per category.", size: "half" },
] as const satisfies readonly WidgetDef[];

export type HelpdeskWidgetKey = (typeof WIDGETS)[number]["key"];
export type ActivityWidgetKey = (typeof ACTIVITY_WIDGETS)[number]["key"];
export type WidgetKey =
  | HelpdeskWidgetKey
  | ActivityWidgetKey
  | (typeof PROBLEM_WIDGETS)[number]["key"]
  | (typeof CHANGE_WIDGETS)[number]["key"]
  | (typeof ASSET_WIDGETS)[number]["key"]
  | (typeof PROJECT_WIDGETS)[number]["key"]
  | (typeof RELEASE_WIDGETS)[number]["key"]
  | (typeof PURCHASE_WIDGETS)[number]["key"]
  | (typeof CONTRACT_WIDGETS)[number]["key"]
  | (typeof CMDB_WIDGETS)[number]["key"]
  | (typeof SOFTWARE_WIDGETS)[number]["key"];
export type LayoutItem = { key: WidgetKey; size: WidgetSize };

/** Phase 383: the key numbers first, then the reference's Helpdesk dashboard in its order, then the counters. */
export const DEFAULT_LAYOUT: LayoutItem[] = [
  { key: "kpis", size: "full" },
  // Phase 387: what stands out, under the key numbers.
  { key: "insights", size: "full" },
  // Phase 406: the request inflow, a row across the page as on the reference's Helpdesk dashboard.
  { key: "inflow", size: "full" },
  // Phase 384: the analytics after the key numbers.
  { key: "forecast", size: "half" },
  { key: "sla-heatmap", size: "half" },
  { key: "workload", size: "half" },
  { key: "ageing", size: "half" },
  { key: "by-technician", size: "half" },
  { key: "by-mode", size: "half" },
  { key: "trend", size: "half" },
  { key: "sla-by-technician", size: "half" },
  { key: "approaching-sla", size: "half" },
  { key: "sla-violated", size: "half" },
  { key: "received", size: "half" },
  { key: "completed", size: "half" },
  // Phase 406: three thirds on one row, so the new widget leaves no gap among the halves.
  { key: "unassigned-open", size: "third" },
  { key: "by-priority", size: "third" },
  { key: "by-category", size: "third" },
  { key: "tiles", size: "full" },
];

const all = (list: readonly WidgetDef[], except: string[] = []): LayoutItem[] => list.filter((w) => !except.includes(w.key)).map((w) => ({ key: w.key as WidgetKey, size: w.size }));

/**
 * The dashboards, in the switcher's order. `module` is the permission module whose view scope the
 * dashboard needs (no scope: not listed); `group` says whether the group filter applies (assets and
 * projects have no technician group); `site` whether the site filter does (Phase 373: software
 * compliance counts across every site, so its dashboard has none).
 */
export const DASHBOARDS = {
  helpdesk: { label: "Helpdesk", module: "requests", group: true, site: true, widgets: WIDGETS as readonly WidgetDef[], standard: DEFAULT_LAYOUT },
  // Second, never first: the first is the one /dashboard opens on without a name in the address.
  activities: { label: "Activities", module: "requests", group: true, site: true, widgets: ACTIVITY_WIDGETS as readonly WidgetDef[], standard: all(ACTIVITY_WIDGETS) },
  problems: { label: "Problems", module: "problems", group: true, site: true, widgets: PROBLEM_WIDGETS as readonly WidgetDef[], standard: all(PROBLEM_WIDGETS, ["prb-by-technician"]) },
  changes: { label: "Changes", module: "changes", group: true, site: true, widgets: CHANGE_WIDGETS as readonly WidgetDef[], standard: all(CHANGE_WIDGETS, ["chg-by-stage", "chg-upcoming"]) },
  releases: { label: "Releases", module: "releases", group: true, site: true, widgets: RELEASE_WIDGETS as readonly WidgetDef[], standard: all(RELEASE_WIDGETS, ["rel-by-manager"]) },
  assets: { label: "Assets", module: "assets", group: false, site: true, widgets: ASSET_WIDGETS as readonly WidgetDef[], standard: all(ASSET_WIDGETS, ["ast-warranty"]) },
  software: { label: "Software", module: "software", group: false, site: false, widgets: SOFTWARE_WIDGETS as readonly WidgetDef[], standard: all(SOFTWARE_WIDGETS) },
  cmdb: { label: "CMDB", module: "cmdb", group: false, site: true, widgets: CMDB_WIDGETS as readonly WidgetDef[], standard: all(CMDB_WIDGETS) },
  projects: { label: "Projects", module: "projects", group: false, site: true, widgets: PROJECT_WIDGETS as readonly WidgetDef[], standard: all(PROJECT_WIDGETS) },
  purchases: { label: "Purchases", module: "purchases", group: false, site: true, widgets: PURCHASE_WIDGETS as readonly WidgetDef[], standard: all(PURCHASE_WIDGETS) },
  contracts: { label: "Contracts", module: "contracts", group: false, site: true, widgets: CONTRACT_WIDGETS as readonly WidgetDef[], standard: all(CONTRACT_WIDGETS) },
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
    out.push({ key: key as WidgetKey, size: fitSize(key, item.size) });
  }
  return out.length ? out : null;
}

/** A dashboard's layout: the person's own, else the standard one. */
export function parseLayout(json: unknown, dashboard: DashboardKey = "helpdesk"): LayoutItem[] {
  return ownLayout(json, dashboard) ?? DASHBOARDS[dashboard].standard;
}

/**
 * Phase 425: a saved layout shows only what it lists, so a widget added to the product later stays
 * out of sight. Beside the layouts, under "known", the stored value keeps the widgets that existed
 * when each layout was last saved; a widget that is neither known nor shown is new to that person.
 * A layout saved before this was kept counts these as known: the widgets of every dashboard at
 * that time, less the two the Helpdesk dashboard had just gained ("inflow" and "by-category").
 */
const KNOWN = "known";
const AT_START: Partial<Record<DashboardKey, readonly string[]>> = {
  helpdesk: ["kpis", "insights", "forecast", "sla-heatmap", "workload", "ageing", "tiles", "by-technician", "by-priority", "due-soon", "overdue", "reminders", "by-mode", "received", "trend", "approaching-sla", "sla-violated", "unassigned-open", "unassigned", "my-tasks", "itsm", "sla-by-technician", "completed", "online"],
  problems: ["prb-overview", "prb-by-category", "prb-by-impact", "prb-by-urgency", "prb-by-priority", "prb-no-update", "prb-by-closure", "prb-by-technician"],
  changes: ["chg-overview", "chg-by-impact", "chg-by-priority", "chg-by-category", "chg-by-type", "chg-approval-by-type", "chg-by-stage", "chg-upcoming"],
  assets: ["ast-overview", "ast-by-site", "ast-by-state", "ast-by-type", "ast-warranty"],
  projects: ["prj-overview", "prj-by-type", "prj-by-status", "prj-by-priority", "prj-over-estimate"],
  releases: ["rel-overview", "rel-by-stage", "rel-by-status", "rel-by-type", "rel-by-priority", "rel-by-manager"],
  purchases: ["pur-overview", "pur-by-status", "pur-by-vendor", "pur-by-cost-center", "pur-expected"],
  contracts: ["ctr-overview", "ctr-by-type", "ctr-by-vendor", "ctr-expiring"],
  cmdb: ["cmdb-overview", "cmdb-by-type", "cmdb-by-state", "cmdb-by-site"],
  software: ["sw-overview", "sw-compliance", "sw-by-category"],
};
type Stored = Record<string, LayoutItem[] | Record<string, string[]>>;

/** The widgets a person has been shown as existing for one dashboard. */
function knownWidgets(json: unknown, dashboard: DashboardKey): Set<string> {
  const all = json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>)[KNOWN] : null;
  const list = all && typeof all === "object" ? (all as Record<string, unknown>)[dashboard] : null;
  if (Array.isArray(list)) return new Set(list.filter((k): k is string => typeof k === "string"));
  return new Set(AT_START[dashboard] ?? widgetsOf(dashboard).map((w) => w.key));
}

/** Widgets added since a person saved their own layout of a dashboard, which it therefore hides. None without an own layout. */
export function newWidgets(json: unknown, dashboard: DashboardKey): { key: WidgetKey; label: string }[] {
  const own = ownLayout(json, dashboard);
  if (!own) return [];
  const known = knownWidgets(json, dashboard);
  const shown = new Set<string>(own.map((i) => i.key));
  return widgetsOf(dashboard)
    .filter((w) => !known.has(w.key) && !shown.has(w.key))
    .map((w) => ({ key: w.key as WidgetKey, label: w.label }));
}

/** The stored value with one dashboard's layout replaced (null: removed), the others kept. Saving a layout marks every widget of that dashboard as known. */
export function withLayout(json: unknown, dashboard: DashboardKey, layout: LayoutItem[] | null): Stored {
  const out: Stored = {};
  const known: Record<string, string[]> = {};
  for (const k of DASHBOARD_KEYS) {
    if (k === dashboard) continue;
    const own = ownLayout(json, k);
    if (!own) continue;
    out[k] = own;
    known[k] = [...knownWidgets(json, k)];
  }
  if (layout) {
    out[dashboard] = layout;
    known[dashboard] = widgetsOf(dashboard).map((w) => w.key);
  }
  if (Object.keys(known).length) out[KNOWN] = known;
  return out;
}

/** The stored value after the person answered the "new widgets" notice: added at the end of their layout, or left out; either way known from now on. Null when they have no own layout. */
export function withNewWidgets(json: unknown, dashboard: DashboardKey, add: boolean): Stored | null {
  const own = ownLayout(json, dashboard);
  if (!own) return null;
  const sizes = new Map<string, WidgetSize>(widgetsOf(dashboard).map((w) => [w.key, w.size]));
  const more = add ? newWidgets(json, dashboard).map((w) => ({ key: w.key, size: fitSize(w.key, sizes.get(w.key)) })) : [];
  return withLayout(json, dashboard, [...own, ...more]);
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
    .map(({ w }) => ({ key: w.key as WidgetKey, size: fitSize(w.key, get(`size_${w.key}`)) }));
}

/**
 * Phase 390: the widths a widget may take. Widgets laid out full width by default (rows of tiles,
 * overviews, key numbers) are half width at least: narrower, their tiles no longer fit.
 */
export function sizesFor(key: string): readonly WidgetSize[] {
  const own = DASHBOARD_KEYS.flatMap((d) => DASHBOARDS[d].widgets).find((w) => w.key === key);
  return own?.size === "full" ? AT_LEAST_HALF : WIDGET_SIZES;
}
const AT_LEAST_HALF: readonly WidgetSize[] = WIDGET_SIZES.filter((s) => SPAN[s] >= SPAN.half);

/** A stored or sent width, read for this widget: unknown values are half width, too narrow ones its narrowest. */
export function fitSize(key: string, raw: unknown): WidgetSize {
  const size = isWidgetSize(raw) ? raw : "half";
  const offered = sizesFor(key);
  return offered.includes(size) ? size : offered[0];
}

/**
 * Phase 383: how wide each widget is drawn: as laid out, except that the last widget stretches to
 * the end of the last row, so the grid ends square. Phase 390: on the six-column grid, as the
 * browser places them (a widget that does not fit the rest of a row starts the next).
 */
export function drawnSizes(sizes: readonly WidgetSize[]): WidgetSize[] {
  let column = 0;
  for (const size of sizes) {
    if (column + SPAN[size] > 6) column = 0;
    column = (column + SPAN[size]) % 6;
  }
  const out = [...sizes];
  const last = out.length - 1;
  if (last >= 0 && column > 0) out[last] = OF_SPAN[SPAN[out[last]] + 6 - column] ?? out[last];
  return out;
}
