// The request list's advanced filter (the reference's custom view conditions): the shared
// condition language turned into a database filter. Pure, so it can be tested without a
// database. Text comparisons ignore case; additional fields are read from customFields.
import { Prisma } from "@/generated/prisma/client";
import { DAY_CEIL, DAY_FLOOR } from "@/lib/calendar-day";
import { comparesDays, CRITERIA_FIELDS, isCustomField, type Condition, type Criteria, type CriteriaField } from "./criteria";

type Where = Prisma.RequestWhereInput;
const values = (v: Condition["value"]) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);

/** A text field's own filter: the column, or the requester's email. */
function textWhere(field: "subject" | "description" | "requesterEmail", filter: Prisma.StringFilter): Where {
  return field === "requesterEmail" ? { requester: { email: filter } } : { [field]: filter };
}

function textCondition(field: "subject" | "description" | "requesterEmail", c: Condition): Where {
  const v = values(c.value)[0] ?? "";
  const i = { mode: "insensitive" as const };
  switch (c.operator) {
    case "is":
      return textWhere(field, { equals: v, ...i });
    case "isNot":
      return { NOT: textWhere(field, { equals: v, ...i }) };
    case "contains":
      return textWhere(field, { contains: v, ...i });
    case "notContains":
      return { NOT: textWhere(field, { contains: v, ...i }) };
    case "startsWith":
      return textWhere(field, { startsWith: v, ...i });
    case "endsWith":
      return textWhere(field, { endsWith: v, ...i });
    case "isEmpty":
      return field === "requesterEmail" ? { id: { in: [] } } : { OR: [{ [field]: null }, { [field]: "" }] };
    case "isNotEmpty":
      return field === "requesterEmail" ? {} : { AND: [{ NOT: { [field]: null } }, { NOT: { [field]: "" } }] };
    default:
      // A comparison does not apply to text (the conditions refuse it): it finds nothing.
      return { id: { in: [] } };
  }
}

function refCondition(field: Exclude<CriteriaField, "subject" | "description" | "requesterEmail">, c: Condition): Where {
  const vs = values(c.value);
  switch (c.operator) {
    case "is":
      return { [field]: { in: vs } };
    case "isNot":
      // "Is not" keeps requests with the field empty too, as the conditions do elsewhere.
      return { OR: [{ [field]: { notIn: vs } }, { [field]: null }] };
    case "isEmpty":
      return { [field]: null };
    case "isNotEmpty":
      return { NOT: { [field]: null } };
    default:
      return {};
  }
}

/** A value as the field may keep it: as text, and (Phase 224) as a number when it reads as one. */
const equalsAny = (path: string[], x: string): Where[] => [
  { customFields: { path, equals: x } },
  ...(x.trim() !== "" && Number.isFinite(Number(x)) ? [{ customFields: { path, equals: Number(x) } }] : []),
];

/**
 * An additional field (customFields JSON): equality and text matches on its value, and (Phase 224)
 * comparisons of numbers. Number fields keep JSON numbers, so "is 12" also looks for the number 12
 * (it looked only for the text "12" before, and found none).
 */
function customCondition(key: string, c: Condition): Where {
  const path = [key];
  const v = values(c.value);
  const blank: Where = { OR: [{ customFields: { path, equals: "" } }, { customFields: { path, equals: Prisma.AnyNull } }] };
  const dated = dayComparison(path, c, v, blank);
  if (dated) return dated;
  switch (c.operator) {
    case "is":
      return { OR: v.flatMap((x) => equalsAny(path, x)) };
    case "isNot":
      return { NOT: { OR: v.flatMap((x) => equalsAny(path, x)) } };
    case "gt":
      return { customFields: { path, gt: Number(v[0]) } };
    case "lt":
      return { customFields: { path, lt: Number(v[0]) } };
    case "gte":
      return { customFields: { path, gte: Number(v[0]) } };
    case "lte":
      return { customFields: { path, lte: Number(v[0]) } };
    case "between":
    case "notBetween": {
      const [a, b] = [Number(v[0]), Number(v[1])];
      const inside: Where = { AND: [{ customFields: { path, gte: Math.min(a, b) } }, { customFields: { path, lte: Math.max(a, b) } }] };
      // "Not between" keeps requests without the value, as the rules do.
      return c.operator === "between" ? inside : { OR: [{ NOT: inside }, blank] };
    }
    case "contains":
      return { customFields: { path, string_contains: v[0] ?? "" } };
    case "notContains":
      return { NOT: { customFields: { path, string_contains: v[0] ?? "" } } };
    case "startsWith":
      return { customFields: { path, string_starts_with: v[0] ?? "" } };
    case "endsWith":
      return { customFields: { path, string_ends_with: v[0] ?? "" } };
    case "isEmpty":
      // Never filled (no such key, read as null) or emptied.
      return blank;
    case "isNotEmpty":
      return { AND: [{ NOT: { customFields: { path, equals: "" } } }, { NOT: { customFields: { path, equals: Prisma.AnyNull } } }] };
  }
}


/**
 * Phase 264: a comparison naming days (a date field's after, before, between), as text: date fields
 * keep yyyy-mm-dd, which sorts as the days do, and a text bound only meets text values. A one-sided
 * comparison also keeps to the days' bounds, so an emptied value ("") is never before and other
 * text never after. "Not between" keeps requests without a day, as the rules do. Null for anything
 * that is not a comparison of days.
 */
function dayComparison(path: string[], c: Condition, v: string[], blank: Where): Where | null {
  if (!(c.operator === "gt" || c.operator === "lt" || c.operator === "gte" || c.operator === "lte" || c.operator === "between" || c.operator === "notBetween") || !comparesDays(v)) return null;
  const at = (f: { gt?: string; gte?: string; lt?: string; lte?: string }): Where => ({ customFields: { path, ...f } as Prisma.JsonFilter<"Request"> });
  switch (c.operator) {
    case "gt":
      return { AND: [at({ gt: v[0] }), at({ lte: DAY_CEIL })] };
    case "lt":
      return { AND: [at({ lt: v[0] }), at({ gte: DAY_FLOOR })] };
    case "gte":
      return { AND: [at({ gte: v[0] }), at({ lte: DAY_CEIL })] };
    case "lte":
      return { AND: [at({ lte: v[0] }), at({ gte: DAY_FLOOR })] };
    default: {
      // Either order; both ends are days, so they bound the values themselves.
      const [lo, hi] = v[0] <= v[1] ? [v[0], v[1]] : [v[1], v[0]];
      const inside: Where = { AND: [at({ gte: lo }), at({ lte: hi })] };
      return c.operator === "between" ? inside : { OR: [{ NOT: inside }, blank] };
    }
  }
}

/** To and Cc: the request's address lists (stored in lower case). */
function listCondition(field: "to" | "cc", c: Condition): Where {
  const column = field === "to" ? "emailTo" : "emailCc";
  const vs = values(c.value).map((v) => v.trim().toLowerCase());
  switch (c.operator) {
    case "is":
      return { [column]: { hasSome: vs } };
    case "isNot":
      return { NOT: { [column]: { hasSome: vs } } };
    case "isEmpty":
      return { [column]: { isEmpty: true } };
    case "isNotEmpty":
      return { NOT: { [column]: { isEmpty: true } } };
    default:
      return {};
  }
}

export function conditionWhere(c: Condition): Where {
  if (isCustomField(c.field)) return customCondition(c.field.slice(3), c);
  const field = c.field as CriteriaField;
  if (field === "kind") {
    const vs = values(c.value) as ("INCIDENT" | "SERVICE_REQUEST")[];
    return c.operator === "isNot" ? { kind: { notIn: vs } } : c.operator === "is" ? { kind: { in: vs } } : {};
  }
  if (CRITERIA_FIELDS[field].type === "text") return textCondition(field as "subject" | "description" | "requesterEmail", c);
  if (field === "to" || field === "cc") return listCondition(field, c);
  return refCondition(field as Exclude<CriteriaField, "subject" | "description" | "requesterEmail" | "to" | "cc">, c);
}

/** All conditions (match all) or any of them (match any); no conditions filter nothing. */
export function criteriaWhere(criteria: Criteria): Where {
  if (!criteria.conditions.length) return {};
  const parts = criteria.conditions.map(conditionWhere);
  return criteria.match === "any" ? { OR: parts } : { AND: parts };
}
