// The reference's Row Color Settings on the maintenance lists: each person colours rows by one of
// the schedule's own fields (a colour per value, and a default colour for the rest), on the
// columns they pick, at an opacity. The colour is the cells' background; the text keeps the
// theme's colour unless the colour is strong enough to need light or dark text. Pure.
import { LIST_COLUMN_SETS } from "@/lib/list-columns";
import { LIST_COLUMNS as REQUEST_COLUMNS } from "@/lib/requests/list-column-defs";

/** The fields each list can colour by: the reference's own, where the schedule stores them. */
export const ROW_COLOUR_LISTS = {
  // Phase 231: the request list, by the reference's three fields there.
  requests: [
    { key: "status", label: "Status" },
    { key: "priority", label: "Priority" },
    { key: "category", label: "Category" },
  ],
  // Phase 232: the problem and release lists, by the reference's fields there that we keep
  // (releases also offer Workflow, which ours do not have).
  problems: [
    { key: "status", label: "Status" },
    { key: "priority", label: "Priority" },
    { key: "category", label: "Category" },
  ],
  releases: [
    { key: "stage", label: "Stage" },
    { key: "type", label: "Type" },
    { key: "priority", label: "Priority" },
    { key: "impact", label: "Impact" },
    { key: "template", label: "Template" },
    { key: "risk", label: "Risk" },
  ],
  "maintenance.requests": [
    { key: "status", label: "Status" },
    { key: "priority", label: "Priority" },
    { key: "category", label: "Category" },
    { key: "level", label: "Level" },
  ],
  "maintenance.changes": [{ key: "changeType", label: "Change Type" }],
  "maintenance.tasks": [{ key: "priority", label: "Priority" }],
} as const satisfies Record<string, readonly { key: string; label: string }[]>;

export type RowColourList = keyof typeof ROW_COLOUR_LISTS;
export const isRowColourList = (v: unknown): v is RowColourList => typeof v === "string" && Object.hasOwn(ROW_COLOUR_LISTS, v);
export type RowColourField = (typeof ROW_COLOUR_LISTS)[RowColourList][number]["key"];

export type RowColourRule = { value: string; colour: string };
export type RowColourPrefs = {
  /** Colours on in the list view. */
  list: boolean;
  /** Colours on in the Template View too (only while `list` is on, as the reference's switch). */
  template: boolean;
  by: string;
  rules: RowColourRule[];
  /** The Default Color: rows whose value has no colour of its own (null: none). */
  fallback: string | null;
  /** Applies To: column keys; empty means all columns. */
  columns: string[];
  /** 0 to 100. */
  opacity: number;
};

export const MAX_COLOUR_RULES = 30;
const HEX = /^#[0-9a-f]{6}$/;
export const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

/** Columns a list's colours can apply to: the selection box, the actions, the ID, the name, then the list's own columns. */
export function colourColumnsOf(list: RowColourList): { key: string; label: string }[] {
  const named =
    list === "maintenance.requests" || list === "requests"
      ? ["ID", "Subject"]
      : list === "problems"
        ? ["Problem ID", "Title"]
        : list === "releases"
          ? ["Release ID", "Title"]
          : ["Maintenance ID", "Title"];
  return [
    { key: "select", label: "Checkbox" },
    { key: "actions", label: "Actions" },
    { key: "ref", label: named[0] },
    { key: "title", label: named[1] },
    ...(list === "requests" ? REQUEST_COLUMNS : LIST_COLUMN_SETS[list].columns).map((c) => ({ key: c.key, label: c.label })),
  ];
}

/** The page a list's colours show on (to refresh it once they change). */
export const rowColourPath = (list: RowColourList) => (list === "requests" ? "/requests" : LIST_COLUMN_SETS[list].path);

/** Phase 231: the value a request is coloured by: its own status, priority or category (none unset). */
export function requestColourValue(r: { statusId: string; priorityId: string | null; categoryId: string | null }, by: string): string | null {
  return by === "priority" ? r.priorityId : by === "category" ? r.categoryId : by === "status" ? r.statusId : null;
}

/** Phase 232: the value a problem is coloured by: its own status, priority or category. */
export function problemColourValue(p: { status: string; priorityId: string | null; categoryId: string | null }, by: string): string | null {
  return by === "status" ? p.status : by === "priority" ? p.priorityId : by === "category" ? p.categoryId : null;
}

/** Phase 232: the value a release is coloured by: its own stage, type, priority, impact, template or risk. */
export function releaseColourValue(
  r: { stage: string; typeId: string | null; priorityId: string | null; impactId: string | null; templateId: string | null; riskId: string | null },
  by: string,
): string | null {
  const ids: Record<string, string | null> = { stage: r.stage, type: r.typeId, priority: r.priorityId, impact: r.impactId, template: r.templateId, risk: r.riskId };
  return Object.hasOwn(ids, by) ? ids[by] : null;
}

/** Phase 231: what the menu calls the second switch (the request list's cards are its Template View). */
export const templateViewLabel = (list: RowColourList) => (list === "requests" ? "Row colours in Card view" : "Row colours in Template View");

export function defaultRowColours(list: RowColourList): RowColourPrefs {
  return { list: false, template: false, by: ROW_COLOUR_LISTS[list][0].key, rules: [], fallback: null, columns: [], opacity: 100 };
}

const fieldsOf = (list: RowColourList) => new Set<string>(ROW_COLOUR_LISTS[list].map((f) => f.key));

/** A person's settings for one list from everything they stored; anything malformed falls back to the defaults. */
export function rowColoursOf(saved: unknown, list: RowColourList): RowColourPrefs {
  const base = defaultRowColours(list);
  const all = saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
  const mine = all[list];
  if (!mine || typeof mine !== "object" || Array.isArray(mine)) return base;
  const m = mine as Record<string, unknown>;
  const by = typeof m.by === "string" && fieldsOf(list).has(m.by) ? m.by : base.by;
  const seen = new Set<string>();
  const rules = (Array.isArray(m.rules) ? m.rules : [])
    .filter((r): r is RowColourRule => !!r && typeof r === "object" && typeof (r as RowColourRule).value === "string" && isHex((r as RowColourRule).colour))
    .filter((r) => (seen.has(r.value) ? false : (seen.add(r.value), true)))
    .slice(0, MAX_COLOUR_RULES)
    .map((r) => ({ value: r.value, colour: r.colour }));
  const keys = new Set(colourColumnsOf(list).map((c) => c.key));
  const columns = Array.isArray(m.columns) ? [...new Set(m.columns.filter((c): c is string => typeof c === "string" && keys.has(c)))] : [];
  const opacity = typeof m.opacity === "number" && Number.isInteger(m.opacity) && m.opacity >= 0 && m.opacity <= 100 ? m.opacity : 100;
  const list_ = m.list === true;
  return { list: list_, template: list_ && m.template === true, by, rules, fallback: isHex(m.fallback) ? m.fallback : null, columns, opacity };
}

/** The stored settings with one list changed, or put back to its defaults (null). */
export function withRowColours(saved: unknown, list: RowColourList, next: RowColourPrefs | null): Record<string, RowColourPrefs> {
  const out: Record<string, RowColourPrefs> = {};
  const all = saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
  for (const k of Object.keys(all)) if (isRowColourList(k)) out[k] = rowColoursOf(all, k);
  if (next === null) delete out[list];
  else out[list] = rowColoursOf({ [list]: next }, list);
  return out;
}

export type RowColourInput = { by: unknown; values: unknown[]; colours: unknown[]; fallback: unknown; columns: unknown[]; opacity: unknown };

/**
 * The editor's form, checked: the field is one the list offers, each value is one of `known`
 * (that field's ids) and has one colour, colours are #rrggbb, and the opacity is a whole number
 * from 0 to 100. Rows left without a value are skipped.
 */
export function readRowColourForm(
  list: RowColourList,
  input: RowColourInput,
  known: (field: string) => Set<string>,
): { ok: true; value: Omit<RowColourPrefs, "list" | "template"> } | { ok: false; fieldErrors: Record<string, string[]> } {
  const fieldErrors: Record<string, string[]> = {};
  const by = typeof input.by === "string" ? input.by : "";
  if (!fieldsOf(list).has(by)) fieldErrors.by = ["Choose what the rows are coloured by."];
  const ids = fieldsOf(list).has(by) ? known(by) : new Set<string>();
  const rules: RowColourRule[] = [];
  const seen = new Set<string>();
  input.values.forEach((raw, i) => {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) return;
    const colour = String(input.colours[i] ?? "").toLowerCase();
    if (!ids.has(value)) fieldErrors.rules = ["Choose a value from the list for each colour."];
    else if (seen.has(value)) fieldErrors.rules = ["Each value can have one colour only."];
    else if (!isHex(colour)) fieldErrors.rules = ["Pick a colour for each value."];
    else {
      seen.add(value);
      rules.push({ value, colour });
    }
  });
  if (rules.length > MAX_COLOUR_RULES) fieldErrors.rules = [`Colour ${MAX_COLOUR_RULES} values at most.`];
  const fb = typeof input.fallback === "string" ? input.fallback.trim().toLowerCase() : "";
  if (fb && !isHex(fb)) fieldErrors.fallback = ["Pick the default colour, or none."];
  const keys = new Set(colourColumnsOf(list).map((c) => c.key));
  const columns = [...new Set(input.columns.filter((c): c is string => typeof c === "string" && keys.has(c)))];
  const op = typeof input.opacity === "string" && /^\d{1,3}$/.test(input.opacity.trim()) ? Number(input.opacity) : typeof input.opacity === "number" ? input.opacity : NaN;
  if (!Number.isInteger(op) || op < 0 || op > 100) fieldErrors.opacity = ["Opacity is a whole number from 0 to 100."];
  if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };
  return { ok: true, value: { by, rules, fallback: fb || null, columns, opacity: op } };
}

export type RowView = "list" | "template";

/** A row's colour in a view: its value's colour, else the default colour; null when colours are off there or none applies. */
export function rowColour(prefs: RowColourPrefs, value: string | null | undefined, view: RowView): string | null {
  if (!prefs.list || (view === "template" && !prefs.template)) return null;
  const rule = value ? prefs.rules.find((r) => r.value === value) : undefined;
  return rule?.colour ?? prefs.fallback;
}

/** Whether the colour goes on this column (Applies To; none picked means all). */
export const colourApplies = (prefs: RowColourPrefs, column: string) => prefs.columns.length === 0 || prefs.columns.includes(column);

const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);

/** The cell style for a colour: its background at the opacity; light or dark text once the colour is strong enough to matter. */
export function colourStyle(hex: string, opacity: number): { backgroundColor: string; color?: string } {
  const [r, g, b] = [channel(hex, 1), channel(hex, 3), channel(hex, 5)];
  const alpha = Math.round(opacity) / 100;
  const style: { backgroundColor: string; color?: string } = { backgroundColor: `rgba(${r}, ${g}, ${b}, ${alpha})` };
  if (alpha >= 0.6) {
    const lin = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    // Against the colour itself: whichever of near-black and white reads better.
    style.color = (lum + 0.05) / 0.05 >= 1.05 / (lum + 0.05) ? "#0f172a" : "#ffffff";
  }
  return style;
}
