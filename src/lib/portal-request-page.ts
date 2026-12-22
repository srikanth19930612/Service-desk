// The portal's request page layout (the reference's Details Page Layouts, requester side): the
// tabs requesters see and their order, the Details tab's blocks, the properties in the side
// panel, and whether a Requester details card follows or comes first. Pure: the page, the
// Setup form and the tests share it.

import { customProperty, isCustomProperty, type CustomPropertyKey } from "@/lib/custom-property";

export const PORTAL_PROPERTIES = [
  ["requestId", "Request ID"],
  ["status", "Status"],
  ["kind", "Request type"],
  ["technician", "Technician"],
  ["requester", "Requester"],
  ["createdAt", "Raised on"],
  ["lastActivityAt", "Last updated"],
  ["approvalStatus", "Approval status"],
  ["attachments", "Attachments"],
  ["priority", "Priority"],
  ["group", "Group"],
  ["site", "Site"],
  ["category", "Category"],
  ["subCategory", "Sub category"],
  ["item", "Item"],
  ["impact", "Impact"],
  ["urgency", "Urgency"],
  ["level", "Level"],
  ["mode", "Mode"],
  ["sla", "SLA"],
  ["dueBy", "Due by"],
  ["responseDueBy", "Response due by"],
  ["respondedAt", "Responded on"],
  ["resolvedAt", "Resolved on"],
  ["closedAt", "Completed on"],
  ["createdBy", "Created by"],
  ["department", "Department"],
  ["template", "Template"],
  ["editor", "Editor"],
] as const;
export type PortalPropertyKey = (typeof PORTAL_PROPERTIES)[number][0];

/** As in the reference: at most this many properties in the panel. */
export const MAX_PORTAL_PROPERTIES = 20;

export const PORTAL_CARDS = [
  ["properties", "Properties"],
  ["requester", "Requester details"],
] as const;
export type PortalCardKey = (typeof PORTAL_CARDS)[number][0];

/** A property requesters see: a built-in one, or an additional field shown in the portal ("cf.<key>"). */
export type PortalProperty = PortalPropertyKey | CustomPropertyKey;

/**
 * The tabs a requester may have, in the reference's order. Conversations is always first;
 * Approvals and Reminders show where they apply (the portal's settings, the requester's own
 * request).
 */
export const PORTAL_TABS = [
  ["conversations", "Conversations"],
  ["details", "Details"],
  ["tasks", "Tasks"],
  ["checklists", "Checklists"],
  ["resolution", "Resolution"],
  ["reminders", "Reminders"],
  ["approvals", "Approvals"],
  // Phase 399: the requester escalates their request here, and reads their escalations.
  ["escalation", "Escalation"],
  ["announcements", "Announcements"],
  ["history", "History"],
] as const;
export type PortalTabKey = (typeof PORTAL_TABS)[number][0];
/** Tabs a layout may leave out (Conversations never; Approvals and Escalation follow the portal's settings). */
export const OPTIONAL_PORTAL_TABS: readonly PortalTabKey[] = ["details", "tasks", "checklists", "resolution", "reminders", "announcements", "history"];

/** The Details tab's blocks, as the reference's Details Order. */
export const PORTAL_DETAIL_BLOCKS = [
  ["properties", "Request properties"],
  ["description", "Description"],
  ["resources", "Resource details (service requests)"],
  ["additional", "Additional fields"],
] as const;
export type PortalDetailBlock = (typeof PORTAL_DETAIL_BLOCKS)[number][0];

export type PortalRequestPage = {
  properties: PortalProperty[];
  cards: PortalCardKey[];
  requesterCard: boolean;
  /** The tabs shown, in order, Conversations first. */
  tabs: PortalTabKey[];
  /** Those of `tabs` folded under a More menu (never Conversations). */
  more: PortalTabKey[];
  details: PortalDetailBlock[];
};

const PROPERTY_KEYS = PORTAL_PROPERTIES.map(([k]) => k) as PortalPropertyKey[];
const CARD_KEYS = PORTAL_CARDS.map(([k]) => k) as PortalCardKey[];
const TAB_KEYS = PORTAL_TABS.map(([k]) => k) as PortalTabKey[];
const DETAIL_KEYS = PORTAL_DETAIL_BLOCKS.map(([k]) => k) as PortalDetailBlock[];

/** Known keys once each, in the stored order. */
const known = <K extends string>(stored: unknown, all: readonly K[]) => (Array.isArray(stored) ? stored : []).filter((k, i, list): k is K => all.includes(k as K) && list.indexOf(k) === i);

/** Today's page: the panel's nine rows in their order, no Requester details card, Conversations, Approvals and Escalation. */
export const DEFAULT_PORTAL_REQUEST_PAGE: PortalRequestPage = {
  properties: ["requestId", "status", "kind", "technician", "requester", "createdAt", "lastActivityAt", "approvalStatus", "attachments"],
  cards: ["properties", "requester"],
  requesterCard: false,
  tabs: ["conversations", "approvals", "escalation"],
  more: [],
  details: DETAIL_KEYS,
};

/** A stored layout made whole: known properties once each (the first twenty), both cards in an order. */
export function parsePortalRequestPage(json: unknown): PortalRequestPage | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  const properties: PortalProperty[] = [];
  for (const k of Array.isArray(j.properties) ? j.properties : []) {
    if ((PROPERTY_KEYS.includes(k as PortalPropertyKey) || isCustomProperty(k)) && !properties.includes(k as PortalProperty)) properties.push(k as PortalProperty);
  }
  const cards = known(j.cards, CARD_KEYS);
  // Conversations first, and Approvals and Escalation always among them (Phase 399: a layout saved
  // before the Escalation tab gets it last); a layout saved before tabs could be chosen has today's.
  const stored = Array.isArray(j.tabs) ? known(j.tabs, TAB_KEYS).filter((k) => k !== "conversations") : DEFAULT_PORTAL_REQUEST_PAGE.tabs.slice(1);
  const always = (["approvals", "escalation"] as PortalTabKey[]).filter((k) => !stored.includes(k));
  const tabs: PortalTabKey[] = ["conversations", ...stored, ...always];
  const details = known(j.details, DETAIL_KEYS);
  const more = known(j.more, TAB_KEYS);
  return {
    properties: properties.slice(0, MAX_PORTAL_PROPERTIES),
    cards: [...cards, ...CARD_KEYS.filter((k) => !cards.includes(k))],
    requesterCard: j.requesterCard === true,
    tabs,
    more: tabs.filter((k) => k !== "conversations" && more.includes(k)),
    details: [...details, ...DETAIL_KEYS.filter((k) => !details.includes(k))],
  };
}

/** The tabs that apply, split into those in view and those under More, both in order. */
export function portalTabsInView(layout: PortalRequestPage, applies: (k: PortalTabKey) => boolean) {
  const tabs = layout.tabs.filter(applies);
  return { shown: tabs.filter((k) => !layout.more.includes(k)), more: tabs.filter((k) => layout.more.includes(k)) };
}

export const portalRequestPageOf = (json: unknown): PortalRequestPage => parsePortalRequestPage(json) ?? DEFAULT_PORTAL_REQUEST_PAGE;

/**
 * The layout from the Setup form: "pshow_<key>" ticks a property, "pplace_<key>" its place
 * (smaller first; ties and blanks keep the list's order), "pcard_<key>" a card's place,
 * "requesterCard" the Requester details card, "ptab_<key>" a tab's place, "ptabshow_<key>"
 * an optional tab and "ptabmore_<key>" a tab under More, "pdetail_<key>" a Details block's place.
 */
export function portalRequestPageFromForm(get: (name: string) => string | null, customKeys: readonly string[] = []): PortalRequestPage {
  const sorted = <K extends string>(prefix: string, keys: K[]) =>
    keys
      .map((k, i) => ({ k, i, n: Number(get(`${prefix}_${k}`) || NaN) }))
      .sort((a, b) => (Number.isFinite(a.n) ? a.n : 999) - (Number.isFinite(b.n) ? b.n : 999) || a.i - b.i)
      .map(({ k }) => k);
  return parsePortalRequestPage({
    properties: sorted<PortalProperty>("pplace", [...PROPERTY_KEYS, ...customKeys.map(customProperty)]).filter((k) => get(`pshow_${k}`) === "on"),
    cards: sorted("pcard", CARD_KEYS),
    requesterCard: get("requesterCard") === "on",
    tabs: sorted("ptab", TAB_KEYS).filter((k) => !OPTIONAL_PORTAL_TABS.includes(k) || get(`ptabshow_${k}`) === "on"),
    more: TAB_KEYS.filter((k) => get(`ptabmore_${k}`) === "on"),
    details: sorted("pdetail", DETAIL_KEYS),
  })!;
}

/** What a save stores: null for today's page, else the layout. */
export function portalRequestPageToSave(layout: PortalRequestPage): PortalRequestPage | null {
  return JSON.stringify(layout) === JSON.stringify(DEFAULT_PORTAL_REQUEST_PAGE) ? null : layout;
}
