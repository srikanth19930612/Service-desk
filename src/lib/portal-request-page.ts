// The portal's request page layout (the reference's Details Page Layouts, requester side): the
// properties requesters see in the side panel, in order, and whether a Requester details card
// follows or comes first. Pure: the page, the Setup form and the tests share it.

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

export type PortalRequestPage = { properties: PortalProperty[]; cards: PortalCardKey[]; requesterCard: boolean };

const PROPERTY_KEYS = PORTAL_PROPERTIES.map(([k]) => k) as PortalPropertyKey[];
const CARD_KEYS = PORTAL_CARDS.map(([k]) => k) as PortalCardKey[];

/** Today's page: the panel's nine rows in their order, no Requester details card. */
export const DEFAULT_PORTAL_REQUEST_PAGE: PortalRequestPage = {
  properties: ["requestId", "status", "kind", "technician", "requester", "createdAt", "lastActivityAt", "approvalStatus", "attachments"],
  cards: ["properties", "requester"],
  requesterCard: false,
};

/** A stored layout made whole: known properties once each (the first twenty), both cards in an order. */
export function parsePortalRequestPage(json: unknown): PortalRequestPage | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  const properties: PortalProperty[] = [];
  for (const k of Array.isArray(j.properties) ? j.properties : []) {
    if ((PROPERTY_KEYS.includes(k as PortalPropertyKey) || isCustomProperty(k)) && !properties.includes(k as PortalProperty)) properties.push(k as PortalProperty);
  }
  const cards = (Array.isArray(j.cards) ? j.cards : []).filter((k, i, all): k is PortalCardKey => CARD_KEYS.includes(k as PortalCardKey) && all.indexOf(k) === i);
  return { properties: properties.slice(0, MAX_PORTAL_PROPERTIES), cards: [...cards, ...CARD_KEYS.filter((k) => !cards.includes(k))], requesterCard: j.requesterCard === true };
}

export const portalRequestPageOf = (json: unknown): PortalRequestPage => parsePortalRequestPage(json) ?? DEFAULT_PORTAL_REQUEST_PAGE;

/**
 * The layout from the Setup form: "pshow_<key>" ticks a property, "pplace_<key>" its place
 * (smaller first; ties and blanks keep the list's order), "pcard_<key>" a card's place and
 * "requesterCard" the Requester details card.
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
  })!;
}

/** What a save stores: null for today's page, else the layout. */
export function portalRequestPageToSave(layout: PortalRequestPage): PortalRequestPage | null {
  return JSON.stringify(layout) === JSON.stringify(DEFAULT_PORTAL_REQUEST_PAGE) ? null : layout;
}
