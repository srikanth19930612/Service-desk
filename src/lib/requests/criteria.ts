// Shared condition language for SLAs, business rules and auto-assign exclusions.
import * as z from "zod";
import { isCalendarDay } from "@/lib/calendar-day";

/** Fields a condition can test. "ref" fields hold record ids; "text" fields hold free text. */
export const CRITERIA_FIELDS = {
  kind: { label: "Request kind", type: "enum", options: ["INCIDENT", "SERVICE_REQUEST"] },
  subject: { label: "Subject", type: "text" },
  description: { label: "Description", type: "text" },
  requesterId: { label: "Requester", type: "ref", source: "user" },
  requesterEmail: { label: "Requester email", type: "text" },
  siteId: { label: "Site", type: "ref", source: "site" },
  // Phase 421: the customer company the request is for (its requester's, else its site's).
  customerId: { label: "Customer", type: "ref", source: "customer" },
  // Phase 423: the service contract the request falls under.
  serviceContractId: { label: "Service contract", type: "ref", source: "serviceContract" },
  departmentId: { label: "Department", type: "ref", source: "department" },
  groupId: { label: "Group", type: "ref", source: "group" },
  technicianId: { label: "Technician", type: "ref", source: "technician" },
  statusId: { label: "Status", type: "ref", source: "status" },
  priorityId: { label: "Priority", type: "ref", source: "priority" },
  impactId: { label: "Impact", type: "ref", source: "impact" },
  urgencyId: { label: "Urgency", type: "ref", source: "urgency" },
  levelId: { label: "Level", type: "ref", source: "level" },
  modeId: { label: "Mode", type: "ref", source: "mode" },
  requestTypeId: { label: "Request type", type: "ref", source: "requestType" },
  categoryId: { label: "Category", type: "ref", source: "category" },
  subCategoryId: { label: "Sub category", type: "ref", source: "subCategory" },
  itemId: { label: "Item", type: "ref", source: "item" },
  templateId: { label: "Template", type: "ref", source: "template" },
  // A request raised by email: the addresses the email went to and was copied to (the
  // reference's To and Cc), so a rule can route mail sent to one support address.
  to: { label: "To (email address)", type: "list" },
  cc: { label: "Cc (email address)", type: "list" },
} as const;

export type CriteriaField = keyof typeof CRITERIA_FIELDS;

export const OPERATORS = {
  is: "is",
  isNot: "is not",
  contains: "contains",
  notContains: "does not contain",
  startsWith: "starts with",
  endsWith: "ends with",
  isEmpty: "is empty",
  isNotEmpty: "is not empty",
  // Phase 224: number additional fields compared as numbers, as in custom views (Phase 223).
  gt: "greater than",
  lt: "less than",
  gte: "greater than or equal to",
  lte: "less than or equal to",
  between: "between",
  notBetween: "not between",
} as const;
export type Operator = keyof typeof OPERATORS;

export const TEXT_OPERATORS: Operator[] = ["is", "isNot", "contains", "notContains", "startsWith", "endsWith", "isEmpty", "isNotEmpty"];
export const REF_OPERATORS: Operator[] = ["is", "isNot", "isEmpty", "isNotEmpty"];
/** Phase 224: what a number additional field takes. */
export const NUMBER_OPERATORS: Operator[] = ["is", "isNot", "gt", "lt", "gte", "lte", "between", "notBetween", "isEmpty", "isNotEmpty"];
/** Phase 264: what a date additional field takes: the same comparisons, of days (yyyy-mm-dd). */
export const DATE_OPERATORS: Operator[] = NUMBER_OPERATORS;
/** Phase 264: a date field words the comparisons as a custom view's date columns do. */
const DATE_WORDS: Partial<Record<Operator, string>> = { gt: "after", lt: "before", gte: "on or after", lte: "on or before" };
/** An operator in words; a date field's comparisons say after and before. */
export const operatorWord = (op: Operator, date = false) => (date ? (DATE_WORDS[op] ?? OPERATORS[op]) : OPERATORS[op]);
/** The operators that compare numbers or days; between and not between take two, in either order. */
export type Comparison = "gt" | "lt" | "gte" | "lte" | "between" | "notBetween";
export const isComparison = (op: Operator): op is Comparison => op === "gt" || op === "lt" || op === "gte" || op === "lte" || op === "between" || op === "notBetween";
export const isRange = (op: Operator) => op === "between" || op === "notBetween";
const isNumberText = (v: string) => v.trim() !== "" && Number.isFinite(Number(v));
/** Phase 264: a comparison of days, not numbers: every value it names is a calendar day. */
export const comparesDays = (values: readonly string[]) => values.length > 0 && values.every(isCalendarDay);
/** Address lists (To, Cc): one of them is (or none is) the address, or there are none. */
export const LIST_OPERATORS: Operator[] = REF_OPERATORS;

const fieldKeys = Object.keys(CRITERIA_FIELDS) as [CriteriaField, ...CriteriaField[]];
const operatorKeys = Object.keys(OPERATORS) as [Operator, ...Operator[]];

/** An additional request field, by its key: `cf.<key>`. */
export type CustomCriteriaField = `cf.${string}`;
export const CUSTOM_FIELD_PATTERN = /^cf\.[a-z][a-z0-9_]{0,39}$/;
export const isCustomField = (f: string): f is CustomCriteriaField => CUSTOM_FIELD_PATTERN.test(f);

export const ConditionSchema = z
  .object({
    field: z.union([z.enum(fieldKeys), z.string().regex(CUSTOM_FIELD_PATTERN).transform((f) => f as CustomCriteriaField)]),
    operator: z.enum(operatorKeys),
    /** "is"/"isNot" on ref fields accept several ids (any of). */
    value: z.union([z.string(), z.array(z.string())]).optional(),
  })
  .refine(
    (c) => {
      // Additional fields hold text, numbers, dates or option keys: every operator applies (a
      // comparison finds nothing on a value that is not a number).
      if (isCustomField(c.field)) return true;
      const type = CRITERIA_FIELDS[c.field].type;
      const allowed = type === "text" ? TEXT_OPERATORS : type === "list" ? LIST_OPERATORS : REF_OPERATORS;
      return allowed.includes(c.operator);
    },
    { error: "This operator does not apply to that field." },
  )
  .refine((c) => c.operator === "isEmpty" || c.operator === "isNotEmpty" || (c.value !== undefined && c.value.length > 0), {
    error: "Enter a value.",
  })
  // Phase 224: a comparison takes a number, a range two. Phase 264: or days (yyyy-mm-dd), never a mix.
  .refine(
    (c) => {
      if (!isComparison(c.operator)) return true;
      const vs = Array.isArray(c.value) ? c.value : c.value === undefined ? [] : [c.value];
      return vs.length === (isRange(c.operator) ? 2 : 1) && (vs.every(isNumberText) || comparesDays(vs));
    },
    { error: "Enter a number or a date, or both for a range." },
  );

export const CriteriaSchema = z.object({
  match: z.enum(["all", "any"]).default("all"),
  conditions: z.array(ConditionSchema).max(50).default([]),
});

export type Condition = z.infer<typeof ConditionSchema>;
export type Criteria = z.infer<typeof CriteriaSchema>;

/**
 * Flat view of a request that criteria are evaluated against. Additional fields appear as
 * `cf.<key>`: text for single values, a list for multi-select fields, "true" for a ticked box.
 */
export type CriteriaSubject = Partial<Record<Exclude<CriteriaField, ListField>, string | null | undefined>> &
  Partial<Record<ListField, string[] | null | undefined>> &
  Partial<Record<CustomCriteriaField, string | string[] | null | undefined>>;

/** The fields holding a list of addresses. */
export type ListField = "to" | "cc";

/** Additional field keys a criteria object names, e.g. to check they exist when it is saved. */
export function customFieldsIn(criteria: Criteria | null | undefined): string[] {
  return [...new Set((criteria?.conditions ?? []).map((c) => c.field).filter(isCustomField).map((f) => f.slice(3)))];
}

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/**
 * Phase 224: a comparison of numbers. A value that is not a number (empty, text, a list) is not
 * greater, less or between anything; "not between" keeps it, as "is not" keeps empty values.
 * Phase 264: a comparison naming days compares days the same way (yyyy-mm-dd sorts as text); only
 * a calendar day is one, so an empty value or other text is never after, before or between.
 */
function compareNumbers(c: Condition, actual: string | string[] | null | undefined): boolean {
  const raw = Array.isArray(c.value) ? c.value : c.value !== undefined ? [c.value] : [];
  const days = comparesDays(raw);
  // A day as a number that sorts the same way: 2026-05-10 is 20260510.
  const toNumber = days ? (v: string) => Number(v.replaceAll("-", "")) : Number;
  const has = days ? isCalendarDay(actual) : typeof actual === "string" && isNumberText(actual);
  const n = has ? toNumber(actual as string) : NaN;
  const vs = raw.map(toNumber);
  if (isRange(c.operator)) {
    const [lo, hi] = vs[0] <= vs[1] ? [vs[0], vs[1]] : [vs[1], vs[0]];
    const inside = has && n >= lo && n <= hi;
    return c.operator === "between" ? inside : !inside;
  }
  if (!has) return false;
  switch (c.operator) {
    case "gt":
      return n > vs[0];
    case "lt":
      return n < vs[0];
    case "gte":
      return n >= vs[0];
    default:
      return n <= vs[0];
  }
}

export function evaluateCondition(c: Condition, subject: CriteriaSubject): boolean {
  const actual = (subject as Record<string, string | string[] | null | undefined>)[c.field];
  if (isComparison(c.operator)) return compareNumbers(c, actual);
  const values = (Array.isArray(c.value) ? c.value : c.value !== undefined ? [c.value] : []).map(norm);
  // A multi-select field holds a list: "is" means it holds one of the values, "is not" that it
  // holds none of them, and the text operators look at each entry.
  if (Array.isArray(actual)) {
    const list = actual.map(norm).filter(Boolean);
    switch (c.operator) {
      case "isEmpty":
        return list.length === 0;
      case "isNotEmpty":
        return list.length > 0;
      case "is":
        return list.some((a) => values.includes(a));
      case "isNot":
        return !list.some((a) => values.includes(a));
      case "contains":
        return list.some((a) => values.some((v) => a.includes(v)));
      case "notContains":
        return list.every((a) => values.every((v) => !a.includes(v)));
      case "startsWith":
        return list.some((a) => values.some((v) => a.startsWith(v)));
      case "endsWith":
        return list.some((a) => values.some((v) => a.endsWith(v)));
    }
  }
  const a = norm(actual);
  switch (c.operator) {
    case "isEmpty":
      return a === "";
    case "isNotEmpty":
      return a !== "";
    case "is":
      return values.includes(a);
    case "isNot":
      return !values.includes(a);
    case "contains":
      return values.some((v) => a.includes(v));
    case "notContains":
      return values.every((v) => !a.includes(v));
    case "startsWith":
      return values.some((v) => a.startsWith(v));
    case "endsWith":
      return values.some((v) => a.endsWith(v));
  }
}

/** True when the subject matches. An empty condition list matches everything. */
export function evaluateCriteria(criteria: Criteria | null | undefined, subject: CriteriaSubject): boolean {
  if (!criteria || criteria.conditions.length === 0) return true;
  return criteria.match === "any"
    ? criteria.conditions.some((c) => evaluateCondition(c, subject))
    : criteria.conditions.every((c) => evaluateCondition(c, subject));
}

/** Parses stored JSON defensively: a malformed rule never matches instead of crashing. */
export function parseCriteria(json: unknown): Criteria | null {
  const parsed = CriteriaSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/**
 * Phase 289: whether a stored rule's conditions match. Conditions that cannot be read never match
 * (an unreadable rule is not a rule with no conditions, which would match every request).
 */
export function storedCriteriaMatch(json: unknown, subject: CriteriaSubject): boolean {
  const criteria = parseCriteria(json);
  return criteria ? evaluateCriteria(criteria, subject) : false;
}

/**
 * Phase 289: a stored rule's conditions for its editor. Each condition is read on its own, so one
 * that no longer reads (an operator or value rules since tightened, a field taken out) does not
 * empty the editor, which would make a save match every request. The ones that do not read are
 * described, for the page to show; the save keeps only what the editor sends.
 */
export function criteriaForEditor(json: unknown): { criteria: Criteria; unreadable: string[] } {
  const raw = json && typeof json === "object" ? (json as { match?: unknown; conditions?: unknown }) : {};
  const match = raw.match === "any" ? "any" : "all";
  const list = Array.isArray(raw.conditions) ? raw.conditions : [];
  const conditions: Condition[] = [];
  const unreadable: string[] = [];
  for (const c of list.slice(0, 50)) {
    const parsed = ConditionSchema.safeParse(c);
    if (parsed.success) conditions.push(parsed.data);
    else unreadable.push(describeRaw(c));
  }
  return { criteria: { match, conditions }, unreadable };
}

/** "field operator value" for a condition that cannot be read, as stored. */
function describeRaw(c: unknown): string {
  if (!c || typeof c !== "object") return String(c).slice(0, 120);
  const { field, operator, value } = c as { field?: unknown; operator?: unknown; value?: unknown };
  const text = [field, operator, Array.isArray(value) ? value.join(", ") : value].filter((x) => x !== undefined && x !== null && x !== "").map(String).join(" ");
  return (text || JSON.stringify(c)).slice(0, 120);
}
