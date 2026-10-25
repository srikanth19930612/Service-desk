// The request details page layout (the reference's Details Page Layouts, technician side): the
// order of the tabs and which go under More, of the Details tab's blocks and of the side panel.
// Pure: the page, the Setup and personal forms and the tests share it.

export const REQUEST_TABS = [
  ["conversations", "Conversations"],
  ["details", "Details"],
  ["approvals", "Approvals"],
  ["tasks", "Tasks"],
  ["history", "History"],
  ["checklists", "Checklists"],
  ["reminders", "Reminders"],
  ["worklogs", "Worklogs"],
  ["status-time", "Time in status"],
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
  ["previous", "Previous requests from the requester"],
] as const;
export type PaneBlockKey = (typeof PANE_BLOCKS)[number][0];

export type RequestLayout = { tabs: RequestTabKey[]; more: RequestTabKey[]; details: DetailBlockKey[]; pane: PaneBlockKey[] };

const keysOf = <K extends string>(list: readonly (readonly [K, string])[]) => list.map(([k]) => k);

/** Today's page: every tab in view in the reference's order, blocks as they always were. */
export const DEFAULT_REQUEST_LAYOUT: RequestLayout = {
  tabs: keysOf(REQUEST_TABS),
  more: [],
  details: keysOf(DETAIL_BLOCKS),
  pane: keysOf(PANE_BLOCKS),
};

/** Known keys once each, in the stored order, then any it left out (a tab added later) in their usual order. */
function order<K extends string>(stored: unknown, all: K[]): K[] {
  const seen = new Set<K>();
  for (const k of Array.isArray(stored) ? stored : []) if (typeof k === "string" && all.includes(k as K)) seen.add(k as K);
  return [...seen, ...all.filter((k) => !seen.has(k))];
}

/** A stored layout made whole: unknown and repeated keys dropped, the locked tabs first and in view. */
export function parseRequestLayout(json: unknown): RequestLayout | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  const rest = order(j.tabs, keysOf(REQUEST_TABS)).filter((k) => !LOCKED_TABS.includes(k));
  const under = Array.isArray(j.more) ? j.more : [];
  return { tabs: [...LOCKED_TABS, ...rest], more: rest.filter((k) => under.includes(k)), details: order(j.details, keysOf(DETAIL_BLOCKS)), pane: order(j.pane, keysOf(PANE_BLOCKS)) };
}

/** The layout to use: the person's own while personal layouts are allowed, else the organisation's. */
export function requestLayoutFor(personal: unknown, org: { layout: unknown; allowPersonal: boolean }): RequestLayout {
  return (org.allowPersonal ? parseRequestLayout(personal) : null) ?? parseRequestLayout(org.layout) ?? DEFAULT_REQUEST_LAYOUT;
}

/** The tabs in view and those under More, in order. */
export function splitTabs(layout: RequestLayout) {
  return { shown: layout.tabs.filter((k) => !layout.more.includes(k)), more: layout.tabs.filter((k) => layout.more.includes(k)) };
}

/**
 * The layout from the form: "tab_<key>", "detail_<key>" and "pane_<key>" are order numbers,
 * "more_<key>" a checkbox. Ties and blanks keep the usual order.
 */
export function requestLayoutFromForm(get: (name: string) => string | null): RequestLayout {
  const sorted = <K extends string>(prefix: string, keys: K[]) =>
    keys
      .map((k, i) => ({ k, i, n: Number(get(`${prefix}_${k}`) || NaN) }))
      .sort((a, b) => (Number.isFinite(a.n) ? a.n : 999) - (Number.isFinite(b.n) ? b.n : 999) || a.i - b.i)
      .map(({ k }) => k);
  const tabs = sorted("tab", keysOf(REQUEST_TABS));
  return parseRequestLayout({ tabs, more: tabs.filter((k) => get(`more_${k}`) === "on"), details: sorted("detail", keysOf(DETAIL_BLOCKS)), pane: sorted("pane", keysOf(PANE_BLOCKS)) })!;
}
