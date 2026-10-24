// Shared condition language for SLAs, business rules and auto-assign exclusions.
import * as z from "zod";

/** Fields a condition can test. "ref" fields hold record ids; "text" fields hold free text. */
export const CRITERIA_FIELDS = {
  kind: { label: "Request kind", type: "enum", options: ["INCIDENT", "SERVICE_REQUEST"] },
  subject: { label: "Subject", type: "text" },
  description: { label: "Description", type: "text" },
  requesterId: { label: "Requester", type: "ref", source: "user" },
  requesterEmail: { label: "Requester email", type: "text" },
  siteId: { label: "Site", type: "ref", source: "site" },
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
} as const;
export type Operator = keyof typeof OPERATORS;

export const TEXT_OPERATORS: Operator[] = ["is", "isNot", "contains", "notContains", "startsWith", "endsWith", "isEmpty", "isNotEmpty"];
export const REF_OPERATORS: Operator[] = ["is", "isNot", "isEmpty", "isNotEmpty"];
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
      // Additional fields hold text, numbers, dates or option keys: every operator applies.
      if (isCustomField(c.field)) return true;
      const type = CRITERIA_FIELDS[c.field].type;
      const allowed = type === "text" ? TEXT_OPERATORS : type === "list" ? LIST_OPERATORS : REF_OPERATORS;
      return allowed.includes(c.operator);
    },
    { error: "This operator does not apply to that field." },
  )
  .refine((c) => c.operator === "isEmpty" || c.operator === "isNotEmpty" || (c.value !== undefined && c.value.length > 0), {
    error: "Enter a value.",
  });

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

export function evaluateCondition(c: Condition, subject: CriteriaSubject): boolean {
  const actual = (subject as Record<string, string | string[] | null | undefined>)[c.field];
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
