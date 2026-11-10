// The Home dashboard's widgets and each person's layout (which widgets, in what order, how
// wide). Pure: no database access, so the page, the save action and the tests share it.

export type WidgetSize = "half" | "full";
export type LayoutItem = { key: WidgetKey; size: WidgetSize };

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
] as const;
export type WidgetKey = (typeof WIDGETS)[number]["key"];

const KEYS = new Set<string>(WIDGETS.map((w) => w.key));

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

/** A stored layout, keeping known widgets once each; anything unusable gives the standard one. */
export function parseLayout(json: unknown): LayoutItem[] {
  if (!Array.isArray(json)) return DEFAULT_LAYOUT;
  const seen = new Set<string>();
  const out: LayoutItem[] = [];
  for (const item of json) {
    const key = item && typeof item.key === "string" ? item.key : "";
    if (!KEYS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({ key: key as WidgetKey, size: item.size === "full" ? "full" : "half" });
  }
  return out.length ? out : DEFAULT_LAYOUT;
}

/**
 * The layout from the Customise form: for each widget, "show_<key>" (checkbox), "order_<key>"
 * (a number) and "size_<key>". Widgets are sorted by order, then by their place in WIDGETS.
 */
export function layoutFromForm(get: (name: string) => string | null): LayoutItem[] {
  return WIDGETS.map((w, i) => ({ w, i, order: Number(get(`order_${w.key}`)) }))
    .filter(({ w }) => get(`show_${w.key}`) === "on")
    .sort((a, b) => (Number.isFinite(a.order) ? a.order : 999) - (Number.isFinite(b.order) ? b.order : 999) || a.i - b.i)
    .map(({ w }) => ({ key: w.key, size: get(`size_${w.key}`) === "full" ? "full" : "half" }));
}
