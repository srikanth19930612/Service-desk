// A request template's form layout (the reference's template form designer, technician view):
// the request form's fields in titled sections of two columns. A layout only arranges: every
// field stays on the form (hidden ones too, so form rules can show them), and the template's
// Hidden column still decides what shows. Pure: the form, the template page and tests share it.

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
  ["additional", "Additional fields (all of them, as one block)"],
] as const;
export type FormItemKey = (typeof FORM_ITEMS)[number][0];

export const MAX_FORM_SECTIONS = 6;

export type FormSection = { title: string; left: FormItemKey[]; right: FormItemKey[] };
export type FormLayout = { sections: FormSection[] };

const KEYS = FORM_ITEMS.map(([k]) => k) as FormItemKey[];

/** The request form as it always was. */
export const DEFAULT_FORM_LAYOUT: FormLayout = {
  sections: [
    { title: "", left: ["requestTypeId", "statusId", "modeId", "levelId"], right: ["impactId", "impactDetails", "urgencyId", "priorityId", "slaId"] },
    { title: "Requester details", left: ["requesterId", "emailsToNotify"], right: ["assets"] },
    { title: "", left: ["siteId", "groupId", "technicianId"], right: ["categoryId", "subCategoryId", "itemId"] },
    { title: "", left: ["subject", "description", "attachments"], right: [] },
    { title: "", left: ["additional"], right: [] },
  ],
};

/**
 * A stored layout made whole: known items once each, at most six sections, and every item the
 * layout leaves out added to the end of the last section (a layout never removes a field).
 */
export function parseFormLayout(json: unknown): FormLayout | null {
  if (!json || typeof json !== "object" || !Array.isArray((json as { sections?: unknown }).sections)) return null;
  const seen = new Set<FormItemKey>();
  const take = (list: unknown) => {
    const out: FormItemKey[] = [];
    for (const k of Array.isArray(list) ? list : []) {
      if (typeof k === "string" && KEYS.includes(k as FormItemKey) && !seen.has(k as FormItemKey)) {
        seen.add(k as FormItemKey);
        out.push(k as FormItemKey);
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
 * sections after the last used one are dropped.
 */
export function formLayoutFromForm(get: (name: string) => string | null): FormLayout {
  const sections: FormSection[] = Array.from({ length: MAX_FORM_SECTIONS }, (_, i) => ({ title: (get(`ftitle_${i + 1}`) ?? "").trim(), left: [], right: [] }));
  const placed = KEYS.map((k, i) => {
    const s = Number(get(`fsection_${k}`));
    return { k, i, s: Number.isInteger(s) && s >= 1 && s <= MAX_FORM_SECTIONS ? s : sections.length, right: get(`fcolumn_${k}`) === "right", n: Number(get(`forder_${k}`) || NaN) };
  }).sort((a, b) => (Number.isFinite(a.n) ? a.n : 999) - (Number.isFinite(b.n) ? b.n : 999) || a.i - b.i);
  for (const p of placed) sections[p.s - 1][p.right ? "right" : "left"].push(p.k);
  while (sections.length > 1 && !sections[sections.length - 1].left.length && !sections[sections.length - 1].right.length) sections.pop();
  return parseFormLayout({ sections })!;
}

/**
 * What a template save stores: undefined when the page posted no designer (keep what is
 * stored), null for the standard form (asked for, or arranged exactly as it), else the layout.
 */
export function formLayoutToSave(get: (name: string) => string | null): FormLayout | null | undefined {
  if (get("resetLayout") === "on") return null;
  if (get("fsection_subject") === null) return undefined;
  const layout = formLayoutFromForm(get);
  return JSON.stringify(layout) === JSON.stringify(DEFAULT_FORM_LAYOUT) ? null : layout;
}
