// The request list's advanced filter (the reference's custom view conditions): the shared
// condition language turned into a database filter. Pure, so it can be tested without a
// database. Text comparisons ignore case; additional fields are read from customFields.
import { Prisma } from "@/generated/prisma/client";
import { CRITERIA_FIELDS, isCustomField, type Condition, type Criteria, type CriteriaField } from "./criteria";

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

/** An additional field (customFields JSON): equality and text matches on its value. */
function customCondition(key: string, c: Condition): Where {
  const path = [key];
  const v = values(c.value);
  switch (c.operator) {
    case "is":
      return { OR: v.map((x) => ({ customFields: { path, equals: x } })) };
    case "isNot":
      return { NOT: { OR: v.map((x) => ({ customFields: { path, equals: x } })) } };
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
      return { OR: [{ customFields: { path, equals: "" } }, { customFields: { path, equals: Prisma.AnyNull } }] };
    case "isNotEmpty":
      return { AND: [{ NOT: { customFields: { path, equals: "" } } }, { NOT: { customFields: { path, equals: Prisma.AnyNull } } }] };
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
