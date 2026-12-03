// Form rules: show, hide, require or fill request form fields when conditions hold.
// Pure (no database, no React) so the browser and the request service run the same code:
// the browser while people type, the server again on submit.
import * as z from "zod";
import { describeStored } from "@/lib/describe-stored";
import { evaluateCriteria, parseCriteria, type Criteria, type CriteriaSubject } from "./criteria";
import { TEMPLATE_FIELDS, type FieldConfig } from "./form-fields";

export const FORM_RULE_ACTIONS = {
  show: "Show",
  hide: "Hide",
  require: "Make mandatory",
  optional: "Make optional",
  set: "Fill in (when empty)",
} as const;
export type FormRuleActionType = keyof typeof FORM_RULE_ACTIONS;

/** Standard fields rules can act on (subject and requester are always shown and mandatory). */
export const RULE_FIELD_KEYS = TEMPLATE_FIELDS.map((f) => f.key) as string[];
const FIELD_PATTERN = /^cf\.[a-z][a-z0-9_]{0,39}$/;
/** Field names on the problem, change and release forms (src/lib/form-rule-modules.ts checks them per module). */
const MODULE_FIELD_PATTERN = /^[a-z][A-Za-z]{1,40}$/;

export const FormRuleActionSchema = z
  .object({
    type: z.enum(Object.keys(FORM_RULE_ACTIONS) as [FormRuleActionType, ...FormRuleActionType[]]),
    field: z.string().refine((f) => RULE_FIELD_KEYS.includes(f) || FIELD_PATTERN.test(f) || MODULE_FIELD_PATTERN.test(f), { error: "Choose a field." }),
    value: z.string().max(500).optional(),
  })
  .refine((a) => a.type !== "set" || Boolean(a.value?.trim()), { error: "Enter the value to fill in.", path: ["value"] });
export const FormRuleActionsSchema = z.array(FormRuleActionSchema).min(1, { error: "Add at least one action." }).max(30);
export type FormRuleAction = z.infer<typeof FormRuleActionSchema>;

export type FormRule = {
  id: string;
  name: string;
  scope: "ALL" | "INCIDENT" | "SERVICE_REQUEST";
  templateId: string | null;
  conditions: Criteria | null;
  actions: FormRuleAction[];
};

/**
 * Phase 294: a form rule's stored actions read one by one for its editor, whatever its conditions.
 * The editor used to take them from toFormRule, which gives none when the conditions do not read, so
 * a save replaced them with the editor's starting "Show" action; actions that do not read were
 * dropped without a word. The editor now gets those that read, and the others in words for a warning.
 */
export function formRuleActionsForEditor(json: unknown): { actions: FormRuleAction[]; unreadable: string[] } {
  const actions: FormRuleAction[] = [];
  const unreadable: string[] = [];
  for (const a of (Array.isArray(json) ? json : []).slice(0, 30)) {
    const parsed = FormRuleActionSchema.safeParse(a);
    if (parsed.success) actions.push(parsed.data);
    else unreadable.push(describeStored(a, ["type", "field", "value"]));
  }
  return { actions, unreadable };
}

/** Parses a stored rule defensively: malformed conditions never match, bad actions are dropped. */
export function toFormRule(row: { id: string; name: string; scope: FormRule["scope"]; templateId: string | null; conditions: unknown; actions: unknown }): FormRule {
  const actions = Array.isArray(row.actions) ? row.actions.flatMap((a) => (FormRuleActionSchema.safeParse(a).success ? [a as FormRuleAction] : [])) : [];
  const conditions = parseCriteria(row.conditions);
  return { id: row.id, name: row.name, scope: row.scope, templateId: row.templateId, conditions, actions: conditions ? actions : [] };
}

/** Rules for one form: matching kind, and either for every template or for this one. Keeps order. */
export function rulesFor(rules: FormRule[], kind: "INCIDENT" | "SERVICE_REQUEST", templateId: string | null) {
  return rules.filter((r) => (r.scope === "ALL" || r.scope === kind) && (!r.templateId || r.templateId === templateId));
}

export type FieldState = Record<string, { hidden: boolean; required: boolean }>;
export type FormValues = Record<string, string | string[] | null | undefined>;

/** The template's settings for every field a rule touches; fields not configured are shown and optional. */
export function baseState(config: FieldConfig, fields: string[], customRequired: Set<string> = new Set()): FieldState {
  const state: FieldState = {};
  for (const f of fields) state[f] = { hidden: Boolean(config[f]?.hidden), required: Boolean(config[f]?.required) || customRequired.has(f) };
  return state;
}

const empty = (v: FormValues[string]) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/** Fill-ins can make further rules match, so rules run again until nothing changes, at most this often. */
export const MAX_PASSES = 5;

/**
 * Applies matching rules in order on top of the template's settings; a later rule wins over an
 * earlier one for the same field. "set" only fills empty fields, so it never overwrites what
 * someone typed and evaluation settles.
 */
export function evaluateFormRules(rules: FormRule[], values: FormValues, base: FieldState) {
  const current: FormValues = { ...values };
  const filled: Record<string, string> = {};
  let state: FieldState = {};
  let passes = 0;
  while (passes < MAX_PASSES) {
    passes++;
    state = Object.fromEntries(Object.entries(base).map(([k, s]) => [k, { ...s }]));
    // Lists (multi-select fields) are kept: conditions on them test each entry.
    const subject = current as CriteriaSubject;
    let changed = false;
    for (const rule of rules) {
      if (!rule.conditions || !evaluateCriteria(rule.conditions, subject)) continue;
      for (const a of rule.actions) {
        const s = (state[a.field] ??= { hidden: false, required: false });
        if (a.type === "show") s.hidden = false;
        else if (a.type === "hide") s.hidden = true;
        else if (a.type === "require") s.required = true;
        else if (a.type === "optional") s.required = false;
        else if (a.type === "set" && a.value && empty(current[a.field])) {
          current[a.field] = a.value;
          filled[a.field] = a.value;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  // A hidden field is never mandatory: nobody can fill it in.
  for (const s of Object.values(state)) if (s.hidden) s.required = false;
  return { state, filled, values: current, passes };
}

/** Template config with the rule outcome laid over it, in the shape the request service checks. */
export function effectiveConfig(config: FieldConfig, state: FieldState): FieldConfig {
  const out: FieldConfig = { ...config };
  for (const [k, s] of Object.entries(state)) out[k] = { hidden: s.hidden, required: s.required };
  return out;
}

/** Every field key the rules act on. */
export function ruleFields(rules: FormRule[]) {
  return [...new Set(rules.flatMap((r) => r.actions.map((a) => a.field)))];
}
