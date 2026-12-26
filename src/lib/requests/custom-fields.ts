// Custom (additional) request fields: validation and display. Pure: no database access, so
// the same rules run in the request service, the forms and the tests.
import { isCalendarDay } from "@/lib/calendar-day";
import { choicesFor } from "./category-choices";

export type CustomFieldType = "TEXT" | "TEXTAREA" | "NUMBER" | "DATE" | "SELECT" | "MULTI_SELECT" | "CHECKBOX";
export type CustomOption = { key: string; label: string };
export type CustomFieldDef = {
  key: string;
  label: string;
  type: CustomFieldType;
  options: unknown;
  helpText?: string | null;
  required: boolean;
  showInPortal: boolean;
  isActive: boolean;
  /** Phase 490: which options each category offers (see category-choices.ts); null: always all of them. */
  categoryChoices?: unknown;
  /** Phase 490: on the portal, only on the forms whose requester view places the field. */
  portalPlacedOnly?: boolean;
};
export type CustomValue = string | number | boolean | string[];
export type CustomValues = Record<string, CustomValue>;

/**
 * Who is filling the fields:
 * - console: technicians; every active field, required ones enforced.
 * - portal: requesters; only fields shown in the portal, anything else posted is ignored.
 * - system: email, maintenance and other automation; only the keys given are set and
 *   nothing is required (nobody is there to fill a missing field in).
 */
export type Audience = "console" | "portal" | "system";

/** Hidden / required overrides from the request template (`cf.<key>`) or form rules. */
export type FieldOverrides = { hidden?: Set<string>; required?: Set<string>; optional?: Set<string> };

export const CUSTOM_PREFIX = "cf.";
export const KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
const MAX_TEXT = 500;
const MAX_TEXTAREA = 10_000;

/** Template settings for custom fields are stored as `cf.<key>` in the template's field config. */
export function templateOverrides(config: Record<string, { hidden?: boolean; required?: boolean }>): FieldOverrides {
  const hidden = new Set<string>();
  const required = new Set<string>();
  const optional = new Set<string>();
  for (const [k, c] of Object.entries(config)) {
    if (!k.startsWith(CUSTOM_PREFIX)) continue;
    const key = k.slice(CUSTOM_PREFIX.length);
    if (c.hidden) hidden.add(key);
    else if (c.required) required.add(key);
    // An explicit "not required" (a form rule's "make optional") overrides a mandatory field.
    else if (c.required === false) optional.add(key);
  }
  return { hidden, required, optional };
}

export function parseOptions(json: unknown): CustomOption[] {
  if (!Array.isArray(json)) return [];
  return json.filter((o): o is CustomOption => typeof o?.key === "string" && typeof o?.label === "string");
}

/** Stored values: a plain object of key → value; anything else reads as empty. */
export function parseValues(json: unknown): CustomValues {
  return json && typeof json === "object" && !Array.isArray(json) ? (json as CustomValues) : {};
}

/** Picks `cf.<key>` entries from a form object. */
export function readCustomInput(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) if (k.startsWith(CUSTOM_PREFIX)) out[k.slice(CUSTOM_PREFIX.length)] = v;
  return out;
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && v.length === 0);

/**
 * Fields a form shows the audience, including ones hidden for now (form rules can show them
 * again), with their effective hidden and required flags.
 */
/** What a form input needs of a field (the request form is a client component: nothing else goes to the browser). */
export type FormFieldDef = Pick<CustomFieldDef, "key" | "label" | "type" | "options" | "helpText" | "categoryChoices"> & { required: boolean; hidden: boolean };

/** The fields a form shows, trimmed to what its inputs need. */
export const formFieldProps = (fields: (CustomFieldDef & { required: boolean; hidden: boolean })[]): FormFieldDef[] =>
  fields.map(({ key, label, type, options, helpText, required, hidden, categoryChoices }) => ({ key, label, type, options, helpText: helpText ?? null, required, hidden, ...(categoryChoices ? { categoryChoices } : {}) }));

/**
 * Phase 490: the fields a portal form has: one marked "only where a requester view places it" is
 * left out of the forms whose view does not (`placed`: the keys the view places on their own).
 */
export const portalFormDefs = <D extends { key: string; portalPlacedOnly?: boolean }>(defs: D[], placed: readonly string[]): D[] => defs.filter((d) => !d.portalPlacedOnly || placed.includes(d.key));

export function formFieldsFor(defs: CustomFieldDef[], audience: Audience, overrides: FieldOverrides = {}) {
  return defs
    .filter((d) => d.isActive && (audience !== "portal" || d.showInPortal))
    .map((d) => {
      const hidden = Boolean(overrides.hidden?.has(d.key));
      return { ...d, hidden, required: !hidden && audience !== "system" && !overrides.optional?.has(d.key) && (d.required || Boolean(overrides.required?.has(d.key))) };
    });
}

/** Fields the audience may fill, in display order, with their effective required flag. */
export function fieldsFor(defs: CustomFieldDef[], audience: Audience, overrides: FieldOverrides = {}) {
  return formFieldsFor(defs, audience, overrides).filter((d) => !d.hidden);
}

/**
 * Phase 285: the option keys a choice field accepts for one record: its options now, and the keys
 * the record already holds (an option removed from the field since stays acceptable there, so its
 * form can post it back). Nothing new outside the options can be chosen.
 */
export function acceptedKeys(def: Pick<CustomFieldDef, "options">, existing: CustomValue | undefined): Set<string> {
  const held = Array.isArray(existing) ? existing.map(String) : typeof existing === "string" && existing ? [existing] : [];
  return new Set([...parseOptions(def.options).map((o) => o.key), ...held]);
}

/** Phase 285: the record's values a choice field no longer offers, for its form to show (marked removed). */
export function removedChoices(def: Pick<CustomFieldDef, "type" | "options">, existing: CustomValue | undefined): string[] {
  if (def.type !== "SELECT" && def.type !== "MULTI_SELECT") return [];
  const offered = new Set(parseOptions(def.options).map((o) => o.key));
  const held = Array.isArray(existing) ? existing.map(String) : typeof existing === "string" && existing ? [existing] : [];
  return held.filter((k) => !offered.has(k));
}

function parseOne(def: CustomFieldDef, input: unknown, existing?: CustomValue): { value?: CustomValue; error?: string } {
  const first = Array.isArray(input) ? input[0] : input;
  const text = typeof first === "string" ? first.trim() : first === undefined || first === null ? "" : String(first).trim();
  switch (def.type) {
    case "TEXT":
    case "TEXTAREA": {
      const max = def.type === "TEXT" ? MAX_TEXT : MAX_TEXTAREA;
      if (text.length > max) return { error: `Up to ${max} characters.` };
      return text ? { value: text } : {};
    }
    case "NUMBER": {
      if (!text) return {};
      const n = Number(text);
      return Number.isFinite(n) ? { value: n } : { error: "Enter a number." };
    }
    case "DATE": {
      if (!text) return {};
      return isCalendarDay(text) ? { value: text } : { error: "Pick a date." };
    }
    case "SELECT": {
      if (!text) return {};
      return acceptedKeys(def, existing).has(text) ? { value: text } : { error: "Choose from the list." };
    }
    case "MULTI_SELECT": {
      const list = (Array.isArray(input) ? input : input === undefined || input === null || input === "" ? [] : [input]).map((v) => String(v).trim()).filter(Boolean);
      const allowed = acceptedKeys(def, existing);
      if (list.some((v) => !allowed.has(v))) return { error: "Choose from the list." };
      const unique = [...new Set(list)];
      return unique.length ? { value: unique } : {};
    }
    case "CHECKBOX":
      return text === "on" || text === "true" || first === true ? { value: true } : {};
  }
}

/**
 * Validates submitted values against the field definitions and merges them into the
 * existing ones. Values of fields the audience cannot fill (inactive, hidden, technician
 * only) are kept as they were, whatever was posted. Errors are keyed `cf.<key>`.
 *
 * Phase 490: with `category` (the forms), a field whose choices follow the category accepts only that
 * category's, plus the value the record holds while its category stays the same; where the category
 * offers none, the field is not asked for.
 */
export function applyCustomValues(
  defs: CustomFieldDef[],
  input: Record<string, unknown>,
  options: { audience: Audience; existing?: CustomValues; overrides?: FieldOverrides; category?: { id: string | null; changed: boolean } },
): { values: CustomValues; errors: Record<string, string[]> } {
  const values: CustomValues = { ...(options.existing ?? {}) };
  const errors: Record<string, string[]> = {};
  for (const field of fieldsFor(defs, options.audience, options.overrides)) {
    const follows = Boolean(options.category && field.categoryChoices);
    const offered = follows ? choicesFor(field, options.category!.id) : [];
    const def = follows ? { ...field, options: offered, required: field.required && offered.length > 0 } : field;
    const held = follows && options.category!.changed ? undefined : options.existing?.[def.key];
    // Automation sets only what it names; forms show every field, so a missing key is empty.
    if (options.audience === "system" && !(def.key in input)) continue;
    const { value, error } = parseOne(def, input[def.key], held);
    if (error) {
      errors[`${CUSTOM_PREFIX}${def.key}`] = [error];
      continue;
    }
    if (isEmpty(value)) {
      delete values[def.key];
      if (def.required) errors[`${CUSTOM_PREFIX}${def.key}`] = [def.type === "CHECKBOX" ? "Tick this box." : "Required."];
    } else {
      values[def.key] = value!;
    }
  }
  return { values, errors };
}

/** A value as text, for the details panel, history and CSV export. */
export function formatCustomValue(def: Pick<CustomFieldDef, "type" | "options">, value: CustomValue | undefined): string {
  if (value === undefined || value === null || value === "") return "";
  const label = (k: string) => parseOptions(def.options).find((o) => o.key === k)?.label ?? k;
  switch (def.type) {
    case "SELECT":
      return label(String(value));
    case "MULTI_SELECT":
      return (Array.isArray(value) ? value : [String(value)]).map(label).join(", ");
    case "CHECKBOX":
      return value === true ? "Yes" : "";
    default:
      return String(value);
  }
}

/** Human-readable changes between two sets of values, for request history. */
export function diffCustomValues(defs: CustomFieldDef[], before: CustomValues, after: CustomValues) {
  const changes: { field: string; label: string; from: string | null; to: string | null }[] = [];
  for (const def of defs) {
    if (JSON.stringify(before[def.key] ?? null) === JSON.stringify(after[def.key] ?? null)) continue;
    changes.push({ field: `${CUSTOM_PREFIX}${def.key}`, label: def.label, from: formatCustomValue(def, before[def.key]) || null, to: formatCustomValue(def, after[def.key]) || null });
  }
  return changes;
}

/**
 * Stored values as conditions see them: `cf.<key>` → text, a list for multi-select fields,
 * "true" for a ticked box. Pure.
 */
export function customSubject(values: CustomValues, defs?: Pick<CustomFieldDef, "key" | "type">[]): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(values)) {
    const type = defs?.find((d) => d.key === k)?.type;
    out[`cf.${k}`] = Array.isArray(v) ? v.map(String) : typeof v === "boolean" ? (v ? "true" : "") : type === "CHECKBOX" && (v === "on" || v === "true") ? "true" : String(v);
  }
  return out;
}
