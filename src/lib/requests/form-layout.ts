// A request template's form layout (the reference's template form designer, technician view):
// the request form's fields in titled sections of two columns. A layout only arranges: every
// field stays on the form (hidden ones too, so form rules can show them), and the template's
// Hidden column still decides what shows. An additional field ("cf.<key>") may be placed on its
// own; the ones not placed stay together in the Additional fields block. Pure: the form, the
// template page and tests share it.

import { customProperty, isCustomProperty, type CustomPropertyKey } from "@/lib/custom-property";

export const FORM_ITEMS = [
  ["requestTypeId", "Request type"],
  ["statusId", "Status"],
  ["modeId", "Mode"],
  ["levelId", "Level"],
  ["impactId", "Impact"],
  ["impactDetails", "Impact details"],
  ["urgencyId", "Urgency"],
  ["priorityId", "Priority"],
  ["slaId", "SLA (service requests, when it can be picked)"],
  ["requesterId", "Requester"],
  ["emailsToNotify", "Emails to notify"],
  ["assets", "Assets (new requests)"],
  ["siteId", "Site"],
  ["groupId", "Group"],
  ["technicianId", "Technician"],
  ["categoryId", "Category"],
  ["subCategoryId", "Sub category"],
  ["itemId", "Item"],
  ["subject", "Subject"],
  ["description", "Description"],
  ["attachments", "Attachments (new requests)"],
  ["createdAt", "Created date (existing requests)"],
  ["resolutionDueAt", "Due by date (existing requests)"],
  ["responseDueAt", "Response due date (existing requests)"],
  ["firstRespondedAt", "Responded time (existing requests, shown)"],
  ["completedAt", "Completed time (existing requests, shown)"],
  ["additional", "Additional fields (all of them, as one block)"],
] as const;
export type FormItemKey = (typeof FORM_ITEMS)[number][0];
/** The request's dates: on the edit form only (a new request has none), as the reference shows them. */
export const DATE_ITEMS = ["createdAt", "resolutionDueAt", "responseDueAt", "firstRespondedAt", "completedAt"] as const satisfies readonly FormItemKey[];
/** The dates a technician may set by hand on the edit form; the other two only show. */
export const EDITABLE_DATE_ITEMS = ["createdAt", "resolutionDueAt", "responseDueAt"] as const satisfies readonly FormItemKey[];
/** A field on the technicians' form: a built-in item or an additional field placed on its own. */
export type FormField = FormItemKey | CustomPropertyKey;

export const MAX_FORM_SECTIONS = 6;

export type FormSection = { title: string; left: FormField[]; right: FormField[] };
export type FormLayout = { sections: FormSection[] };

const KEYS = FORM_ITEMS.map(([k]) => k) as FormItemKey[];

/** The additional fields a layout places on their own. */
export const placedCustomKeys = (layout: { sections: { left: readonly string[]; right: readonly string[] }[] }) =>
  layout.sections.flatMap((s) => [...s.left, ...s.right]).filter(isCustomProperty).map((k) => k.slice(3));

/** The additional fields that stay in the block: those the layout does not place on their own. */
export const customFieldsInBlock = <D extends { key: string }>(defs: D[], layout: { sections: { left: readonly string[]; right: readonly string[] }[] }) => {
  const placed = new Set(placedCustomKeys(layout));
  return defs.filter((d) => !placed.has(d.key));
};

/** The request form as it always was. */
export const DEFAULT_FORM_LAYOUT: FormLayout = {
  sections: [
    { title: "", left: ["requestTypeId", "statusId", "modeId", "levelId"], right: ["impactId", "impactDetails", "urgencyId", "priorityId", "slaId"] },
    { title: "Requester details", left: ["requesterId", "emailsToNotify"], right: ["assets"] },
    { title: "", left: ["siteId", "groupId", "technicianId"], right: ["categoryId", "subCategoryId", "itemId"] },
    { title: "", left: ["subject", "description", "attachments"], right: [] },
    { title: "", left: ["createdAt", "resolutionDueAt", "responseDueAt"], right: ["firstRespondedAt", "completedAt"] },
    { title: "", left: ["additional"], right: [] },
  ],
};

/**
 * A stored layout made whole: known items once each, at most six sections, and every item the
 * layout leaves out added to the end of the last section (a layout never removes a field).
 */
export function parseFormLayout(json: unknown): FormLayout | null {
  if (!json || typeof json !== "object" || !Array.isArray((json as { sections?: unknown }).sections)) return null;
  const seen = new Set<FormField>();
  const take = (list: unknown) => {
    const out: FormField[] = [];
    for (const k of Array.isArray(list) ? list : []) {
      if ((KEYS.includes(k as FormItemKey) || isCustomProperty(k)) && !seen.has(k as FormField)) {
        seen.add(k as FormField);
        out.push(k as FormField);
      }
    }
    return out;
  };
  const sections = ((json as { sections: unknown[] }).sections.slice(0, MAX_FORM_SECTIONS) as unknown[]).map((s) => {
    const raw = s && typeof s === "object" ? (s as { title?: unknown; left?: unknown; right?: unknown }) : {};
    return { title: typeof raw.title === "string" ? raw.title.trim().slice(0, 80) : "", left: take(raw.left), right: take(raw.right) };
  });
  if (!sections.length) sections.push({ title: "", left: [], right: [] });
  sections[sections.length - 1].left.push(...KEYS.filter((k) => !seen.has(k)));
  return { sections };
}

/** The layout a template's forms use: its own, else the standard form. */
export const formLayoutOf = (json: unknown): FormLayout => parseFormLayout(json) ?? DEFAULT_FORM_LAYOUT;

/**
 * The layout from the template page: "fsection_<key>" (1 to 6), "fcolumn_<key>" (left or
 * right), "forder_<key>" its place in that column, "ftitle_<n>" the sections' titles. Empty
 * sections after the last used one are dropped. `customKeys` are the additional fields the
 * page listed ("cf.<key>" rows); one with no section stays in the block.
 */
export function formLayoutFromForm(get: (name: string) => string | null, customKeys: readonly string[] = []): FormLayout {
  const sections: FormSection[] = Array.from({ length: MAX_FORM_SECTIONS }, (_, i) => ({ title: (get(`ftitle_${i + 1}`) ?? "").trim(), left: [], right: [] }));
  const fields: FormField[] = [...KEYS, ...customKeys.map(customProperty)];
  const placed = fields.map((k, i) => {
    const s = Number(get(`fsection_${k}`));
    const inRange = Number.isInteger(s) && s >= 1 && s <= MAX_FORM_SECTIONS;
    return { k, i, s: inRange ? s : isCustomProperty(k) ? null : sections.length, right: get(`fcolumn_${k}`) === "right", n: Number(get(`forder_${k}`) || NaN) };
  })
    .filter((p): p is typeof p & { s: number } => p.s !== null)
    .sort((a, b) => (Number.isFinite(a.n) ? a.n : 999) - (Number.isFinite(b.n) ? b.n : 999) || a.i - b.i);
  for (const p of placed) sections[p.s - 1][p.right ? "right" : "left"].push(p.k);
  while (sections.length > 1 && !sections[sections.length - 1].left.length && !sections[sections.length - 1].right.length) sections.pop();
  return parseFormLayout({ sections })!;
}

/**
 * What a template save stores: undefined when the page posted no designer (keep what is
 * stored), null for the standard form (asked for, or arranged exactly as it), else the layout.
 */
export function formLayoutToSave(get: (name: string) => string | null, customKeys: readonly string[] = []): FormLayout | null | undefined {
  if (get("resetLayout") === "on") return null;
  if (get("fsection_subject") === null) return undefined;
  const layout = formLayoutFromForm(get, customKeys);
  return JSON.stringify(layout) === JSON.stringify(DEFAULT_FORM_LAYOUT) ? null : layout;
}

// ---------------------------------------------------------------------------
// Requester view: the portal's form for the template (the reference's Requester View). Unlike
// the technicians' layout it picks which fields requesters see; each shown field can be left
// read-only (the template's default shows, and anything posted for it is ignored).
// ---------------------------------------------------------------------------

export const REQUESTER_ITEMS = [
  ["requestFor", "Request for (when the portal allows it)"],
  ["editor", "Editor (when the template has the field)"],
  ["requestTypeId", "Request type"],
  ["statusId", "Status"],
  ["modeId", "Mode"],
  ["levelId", "Level"],
  ["impactId", "Impact"],
  ["impactDetails", "Impact details"],
  ["urgencyId", "Urgency"],
  ["priorityId", "Priority"],
  ["siteId", "Site"],
  ["categoryId", "Category"],
  ["subCategoryId", "Sub category"],
  ["itemId", "Item"],
  ["groupId", "Group"],
  ["technicianId", "Technician"],
  ["assets", "Assets (the requester's own)"],
  ["emailsToNotify", "Emails to notify"],
  ["subject", "Subject"],
  ["description", "Description"],
  ["additional", "Additional fields (all of them, as one block)"],
  ["questions", "Service questions"],
  ["attachments", "Attachments"],
  ["createdAt", "Created date (existing requests, shown)"],
  ["resolutionDueAt", "Due by date (existing requests, shown)"],
  ["responseDueAt", "Response due date (existing requests, shown)"],
  ["firstRespondedAt", "Responded time (existing requests, shown)"],
  ["completedAt", "Completed time (existing requests, shown)"],
] as const;
export type RequesterItemKey = (typeof REQUESTER_ITEMS)[number][0];

/**
 * Always on the requester form: the subject, the blocks that check their own required fields,
 * and Request for and the Editor field (shown where they apply; the Editor may be required).
 */
export const PINNED_REQUESTER_ITEMS: readonly RequesterItemKey[] = ["requestFor", "editor", "subject", "additional", "questions"];
/** Pinned items a stored view leaves out go to the top of the form, where they always were. */
const PINNED_FIRST: readonly RequesterItemKey[] = ["requestFor", "editor"];
/** The fields a requester view can show read-only. */
export const READ_ONLY_ITEMS: readonly RequesterItemKey[] = [
  "requestTypeId", "statusId", "modeId", "levelId", "impactId", "impactDetails", "urgencyId", "priorityId", "siteId", "categoryId", "subCategoryId", "itemId", "groupId", "technicianId", "emailsToNotify", "description",
];

/** A field on the portal's form: a requester item or an additional field placed on its own. */
export type RequesterField = RequesterItemKey | CustomPropertyKey;
export type RequesterSection = { title: string; left: RequesterField[]; right: RequesterField[] };
export type RequesterLayout = { sections: RequesterSection[]; readOnly: RequesterItemKey[] };

const REQUESTER_KEYS = REQUESTER_ITEMS.map(([k]) => k) as RequesterItemKey[];

/** The portal form as it always was, with the request's dates after it when the request exists. */
export const DEFAULT_REQUESTER_LAYOUT: RequesterLayout = {
  sections: [
    { title: "", left: ["requestFor", "editor", "subject", "description", "additional", "questions", "attachments"], right: [] },
    { title: "", left: ["createdAt", "resolutionDueAt", "responseDueAt"], right: ["firstRespondedAt", "completedAt"] },
  ],
  readOnly: [],
};

/** A stored requester view made whole: known fields once each, at most six sections, the pinned ones always there. */
export function parseRequesterLayout(json: unknown): RequesterLayout | null {
  if (!json || typeof json !== "object" || !Array.isArray((json as { sections?: unknown }).sections)) return null;
  const seen = new Set<RequesterField>();
  const take = (list: unknown) => {
    const out: RequesterField[] = [];
    for (const k of Array.isArray(list) ? list : []) {
      if ((REQUESTER_KEYS.includes(k as RequesterItemKey) || isCustomProperty(k)) && !seen.has(k as RequesterField)) {
        seen.add(k as RequesterField);
        out.push(k as RequesterField);
      }
    }
    return out;
  };
  const sections = ((json as { sections: unknown[] }).sections.slice(0, MAX_FORM_SECTIONS) as unknown[]).map((s) => {
    const raw = s && typeof s === "object" ? (s as { title?: unknown; left?: unknown; right?: unknown }) : {};
    return { title: typeof raw.title === "string" ? raw.title.trim().slice(0, 80) : "", left: take(raw.left), right: take(raw.right) };
  });
  if (!sections.length) sections.push({ title: "", left: [], right: [] });
  sections[0].left.unshift(...PINNED_FIRST.filter((k) => !seen.has(k)));
  sections[sections.length - 1].left.push(...PINNED_REQUESTER_ITEMS.filter((k) => !PINNED_FIRST.includes(k) && !seen.has(k)));
  const asked = (json as { readOnly?: unknown }).readOnly;
  const readOnly = REQUESTER_KEYS.filter((k) => READ_ONLY_ITEMS.includes(k) && seen.has(k) && Array.isArray(asked) && asked.includes(k));
  return { sections, readOnly };
}

/** The requester view a template's portal form uses: its own, else the usual portal form. */
export const requesterLayoutOf = (json: unknown): RequesterLayout => parseRequesterLayout(json) ?? DEFAULT_REQUESTER_LAYOUT;

/** The fields a requester view shows. */
export const requesterShown = (l: RequesterLayout): RequesterField[] => l.sections.flatMap((s) => [...s.left, ...s.right]);

/** The fields a requester fills in: shown, not read-only, and never the request's dates (those only show). */
export const requesterEditable = (l: RequesterLayout): RequesterField[] =>
  requesterShown(l).filter((k) => !(l.readOnly as readonly string[]).includes(k) && !(DATE_ITEMS as readonly string[]).includes(k));

/**
 * The requester view from the template page: "rsection_<key>" (1 to 6, empty: not shown),
 * "rcolumn_<key>", "rorder_<key>", "rreadonly_<key>" and "rtitle_<n>".
 */
export function requesterLayoutFromForm(get: (name: string) => string | null, customKeys: readonly string[] = []): RequesterLayout {
  const sections: RequesterSection[] = Array.from({ length: MAX_FORM_SECTIONS }, (_, i) => ({ title: (get(`rtitle_${i + 1}`) ?? "").trim(), left: [], right: [] }));
  const placed = ([...REQUESTER_KEYS, ...customKeys.map(customProperty)] as RequesterField[]).map((k, i) => {
    const s = Number(get(`rsection_${k}`) || NaN);
    // A pinned field cannot be left out: with no section it goes to the last section used.
    const section = Number.isInteger(s) && s >= 1 && s <= MAX_FORM_SECTIONS ? s : (PINNED_FIRST as readonly string[]).includes(k) ? 1 : (PINNED_REQUESTER_ITEMS as readonly string[]).includes(k) ? 0 : null;
    return { k, i, s: section, right: get(`rcolumn_${k}`) === "right", n: Number(get(`rorder_${k}`) || NaN) };
  })
    .filter((p) => p.s !== null)
    .sort((a, b) => (Number.isFinite(a.n) ? a.n : 999) - (Number.isFinite(b.n) ? b.n : 999) || a.i - b.i);
  const last = Math.max(1, ...placed.map((p) => p.s ?? 0));
  for (const p of placed) sections[(p.s || last) - 1][p.right ? "right" : "left"].push(p.k);
  while (sections.length > 1 && !sections[sections.length - 1].left.length && !sections[sections.length - 1].right.length) sections.pop();
  const readOnly = REQUESTER_KEYS.filter((k) => get(`rreadonly_${k}`) === "on");
  return parseRequesterLayout({ sections, readOnly })!;
}

/** What a template save stores for the requester view, as formLayoutToSave. */
export function requesterLayoutToSave(get: (name: string) => string | null, customKeys: readonly string[] = []): RequesterLayout | null | undefined {
  if (get("resetRequesterLayout") === "on") return null;
  if (get("rsection_subject") === null) return undefined;
  const layout = requesterLayoutFromForm(get, customKeys);
  return JSON.stringify(layout) === JSON.stringify(DEFAULT_REQUESTER_LAYOUT) ? null : layout;
}

const REQUESTER_ID_FIELDS = ["requestTypeId", "statusId", "modeId", "levelId", "impactId", "urgencyId", "priorityId", "siteId", "categoryId", "subCategoryId", "itemId", "groupId", "technicianId"] as const;

/**
 * The standard fields a portal form posted, as service fields: only those the requester view
 * lets the requester fill in. Anything else posted is ignored, so the template's default
 * stands. Emails are split as on the technicians' form; bad ones are returned.
 */
export function readRequesterFields(layout: RequesterLayout, get: (name: string) => string | null) {
  const editable = new Set<string>(requesterEditable(layout));
  const str = (k: string) => (get(k) ?? "").trim();
  const fields: Record<string, unknown> = {};
  for (const k of REQUESTER_ID_FIELDS) if (editable.has(k)) fields[k] = str(k) || null;
  if (editable.has("impactDetails")) fields.impactDetails = str("impactDetails") || null;
  if (editable.has("description")) fields.description = str("description") || null;
  let badEmails: string[] = [];
  if (editable.has("emailsToNotify")) {
    const emails = str("emailsToNotify").split(/[,;\s]+/).filter(Boolean);
    badEmails = emails.filter((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    fields.emailsToNotify = emails.filter((e) => !badEmails.includes(e));
  }
  return { fields, badEmails };
}
