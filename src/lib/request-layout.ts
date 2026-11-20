// The request details page layout (the reference's Details Page Layouts, technician side): the
// order of the tabs and which go under More, of the Details tab's blocks and of the side panel,
// and the properties in the panel.
// Pure: the page, the Setup and personal forms and the tests share it.

import { customProperty, isCustomProperty, type CustomPropertyKey } from "@/lib/custom-property";

export const REQUEST_TABS = [
  ["conversations", "Conversations"],
  ["details", "Details"],
  ["approvals", "Approvals"],
  ["tasks", "Tasks"],
  ["history", "History"],
  ["checklists", "Checklists"],
  ["reminders", "Reminders"],
  ["worklogs", "Worklogs"],
  // Phase 244: the reference's name (the key stays, so saved layouts keep it).
  ["status-time", "Time elapsed analysis"],
  ["announcements", "Announcements"],
] as const;
export type RequestTabKey = (typeof REQUEST_TABS)[number][0];

/** Always first and always in view, as the reference locks them. */
export const LOCKED_TABS: RequestTabKey[] = ["conversations", "details"];

export const DETAIL_BLOCKS = [
  ["details", "Requester, details, fields, resolution and solutions"],
  ["problem", "Problem"],
  ["changes", "Changes"],
  ["projects", "Projects"],
  ["assets", "Assets"],
] as const;
export type DetailBlockKey = (typeof DETAIL_BLOCKS)[number][0];

export const PANE_BLOCKS = [
  ["properties", "Properties"],
  ["associations", "Associations"],
  // Phase 236: the reference's Requester Details, with the requester's previous requests.
  ["previous", "Requester details"],
] as const;
export type PaneBlockKey = (typeof PANE_BLOCKS)[number][0];

/**
 * The properties in the side panel (the reference's Manage Fields): today's rows first, in
 * their order, then fields a layout may add. Status, Priority, Technician and Group stay
 * editable in place wherever they are put.
 */
export const PANEL_PROPERTIES = [
  ["requestId", "Request ID"],
  ["status", "Status"],
  ["lifeCycle", "Life cycle"],
  ["priority", "Priority"],
  ["technician", "Technician"],
  ["groupSite", "Group & Site"],
  ["tasks", "Tasks"],
  ["checklists", "Checklists"],
  ["reminders", "Reminders"],
  ["approvalStatus", "Approval status"],
  ["attachments", "Attachments"],
  ["dueBy", "Due by"],
  // Phase 230: who is working on the request, with the person's own worklog timer.
  ["worklogTimer", "Worklog timer"],
  ["sla", "SLA"],
  ["responseDue", "Response due"],
  ["resolutionDue", "Resolution due"],
  ["pausedSince", "Paused since"],
  ["resolvedAt", "Resolved"],
  ["closedAt", "Closed"],
  ["requestType", "Request type"],
  ["category", "Category"],
  ["subCategory", "Sub category"],
  ["item", "Item"],
  ["impact", "Impact"],
  ["urgency", "Urgency"],
  ["level", "Level"],
  ["mode", "Mode"],
  ["createdAt", "Created on"],
  ["createdBy", "Created by"],
  ["department", "Department"],
  ["template", "Template"],
] as const;
export type PanelPropertyKey = (typeof PANEL_PROPERTIES)[number][0];
/** The most properties the technicians' side panel shows (the reference's Manage Fields allows 20; Phase 138). */
export const MAX_PANEL_PROPERTIES = 20;

/** A property in the panel: a built-in one, or an additional field ("cf.<key>"). */
export type PanelProperty = PanelPropertyKey | CustomPropertyKey;

/** Today's panel: its nineteen rows (the last three where they apply); Phase 230 added the worklog timer. */
export const DEFAULT_PANEL_PROPERTIES: PanelProperty[] = PANEL_PROPERTIES.slice(0, 19).map(([k]) => k);

export type RequestLayout = { tabs: RequestTabKey[]; more: RequestTabKey[]; details: DetailBlockKey[]; pane: PaneBlockKey[]; properties: PanelProperty[] };

const keysOf = <K extends string>(list: readonly (readonly [K, string])[]) => list.map(([k]) => k);

/** Today's page: every tab in view in the reference's order, blocks as they always were. */
export const DEFAULT_REQUEST_LAYOUT: RequestLayout = {
  tabs: keysOf(REQUEST_TABS),
  more: [],
  details: keysOf(DETAIL_BLOCKS),
  pane: keysOf(PANE_BLOCKS),
  properties: DEFAULT_PANEL_PROPERTIES,
};

/** Known keys once each, in the stored order, then any it left out (a tab added later) in their usual order. */
function order<K extends string>(stored: unknown, all: K[]): K[] {
  const seen = new Set<K>();
  for (const k of Array.isArray(stored) ? stored : []) if (typeof k === "string" && all.includes(k as K)) seen.add(k as K);
  return [...seen, ...all.filter((k) => !seen.has(k))];
}

/** Known keys once each, in the stored order, and nothing else (a choice of what shows). */
function shownIn<K extends string>(stored: unknown[], all: readonly string[], alsoValid: (k: unknown) => boolean = () => false): K[] {
  return [...new Set(stored.filter((k): k is K => typeof k === "string" && (all.includes(k) || alsoValid(k))))];
}

/** A stored layout made whole: unknown and repeated keys dropped, the locked tabs first and in view. */
export function parseRequestLayout(json: unknown): RequestLayout | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  const rest = order(j.tabs, keysOf(REQUEST_TABS)).filter((k) => !LOCKED_TABS.includes(k));
  const under = Array.isArray(j.more) ? j.more : [];
  return {
    tabs: [...LOCKED_TABS, ...rest],
    more: rest.filter((k) => under.includes(k)),
    details: order(j.details, keysOf(DETAIL_BLOCKS)),
    pane: order(j.pane, keysOf(PANE_BLOCKS)),
    // The properties shown, in order; a layout saved before they could be chosen shows today's.
    // A layout saved before the limit keeps its first twenty.
    properties: Array.isArray(j.properties) ? shownIn<PanelProperty>(j.properties, keysOf(PANEL_PROPERTIES), isCustomProperty).slice(0, MAX_PANEL_PROPERTIES) : DEFAULT_PANEL_PROPERTIES,
  };
}

/** The layout to use: the person's own while personal layouts are allowed, else the organisation's. */
export function requestLayoutFor(personal: unknown, org: { layout: unknown; allowPersonal: boolean }): RequestLayout {
  return (org.allowPersonal ? parseRequestLayout(personal) : null) ?? parseRequestLayout(org.layout) ?? DEFAULT_REQUEST_LAYOUT;
}

/** The tabs in view and those under More, in order. */
export function splitTabs(layout: RequestLayout) {
  return { shown: layout.tabs.filter((k) => !layout.more.includes(k)), more: layout.tabs.filter((k) => layout.more.includes(k)) };
}

/** How many properties the layout form ticked (more than MAX_PANEL_PROPERTIES is refused). */
export const tickedPanelProperties = (keys: Iterable<string>) => [...keys].filter((k) => k.startsWith("propshow_")).length;

/**
 * The layout from the form: "tab_<key>", "detail_<key>" and "pane_<key>" are order numbers,
 * "more_<key>" a checkbox. Ties and blanks keep the usual order.
 */
export function requestLayoutFromForm(get: (name: string) => string | null, customKeys: readonly string[] = []): RequestLayout {
  const sorted = <K extends string>(prefix: string, keys: K[]) =>
    keys
      .map((k, i) => ({ k, i, n: Number(get(`${prefix}_${k}`) || NaN) }))
      .sort((a, b) => (Number.isFinite(a.n) ? a.n : 999) - (Number.isFinite(b.n) ? b.n : 999) || a.i - b.i)
      .map(({ k }) => k);
  const tabs = sorted("tab", keysOf(REQUEST_TABS));
  // "prop_<key>" a property's place and "propshow_<key>" whether it shows; a form without them keeps today's panel.
  const offered = [...keysOf(PANEL_PROPERTIES), ...customKeys.map(customProperty)];
  const properties = get("prop_requestId") === null ? undefined : sorted("prop", offered).filter((k) => get(`propshow_${k}`) === "on");
  return parseRequestLayout({ tabs, more: tabs.filter((k) => get(`more_${k}`) === "on"), details: sorted("detail", keysOf(DETAIL_BLOCKS)), pane: sorted("pane", keysOf(PANE_BLOCKS)), properties })!;
}
