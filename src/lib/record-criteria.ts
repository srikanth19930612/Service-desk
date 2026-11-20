// Custom views on the change and release lists (the reference's "New custom view"): conditions on
// a record's columns, matched all together or any of them. Pure: a list passes its field
// catalogue, the time, the time zone and the first day of the week, and gets back a filter.
// A public view comes from another person, so everything read here is checked and capped.
// Safe for the browser: the filter itself is built in record-criteria-where.ts.
import { DateTime } from "luxon";
import * as z from "zod";

export type Option = { value: string; label: string };
/** A filter on one record (a Prisma where object of the list's model). */
export type Where = Record<string, unknown>;

/**
 * A column a condition can test.
 * - text: free text on `path` (a column, or a relation's column such as ["requester", "name"]);
 * - ref: a record id in `column`, its choices from the page's `source` list; with `many`, the column of
 *   each row of a to-many relation (Phase 266: a purchase order's lines), any row matching, and a row
 *   without one taking the record's own `fallback` column (a line "Same as the order");
 * - choice: a fixed value in `column` (the stage), from `options`;
 * - date: a date and time in `column`; with `via`, the column of a related row picked by `match`
 *   (Phase 212: a change stage's own schedule, such as the UAT stage's scheduled start);
 * - flag: yes or no in `column`;
 * - rule: values the list turns into a filter itself (`where`), such as the approval state;
 * - number: a number in `column` (Phase 223: a project's estimated hours and cost);
 * - worked: a number worked out per record, not stored (Phase 226: a purchase order's totals, from
 *   its lines). The list works out the matching records before it filters (custom-view-worked.ts).
 */
export type CriteriaField =
  | { kind: "text"; label: string; path: string[]; nullable?: boolean }
  | { kind: "ref"; label: string; column: string; source: string; nullable?: boolean; many?: string; fallback?: string }
  | { kind: "choice"; label: string; column: string; options: Option[] }
  | { kind: "date"; label: string; column: string; nullable?: boolean; via?: DateVia }
  | { kind: "number"; label: string; column: string; nullable?: boolean; integer?: boolean }
  | { kind: "worked"; label: string; worked: string; nullable?: boolean }
  | { kind: "flag"; label: string; column: string }
  | { kind: "rule"; label: string; options: Option[]; where: (value: string) => Where };
export type FieldCatalogue = Record<string, CriteriaField>;
/** Where a date lives when it is not the record's own: a to-many relation, and the row of it to read (e.g. `{ stage: "uat" }`). */
export type DateVia = { relation: string; match: Record<string, string> };

export const OPERATORS = {
  is: "is",
  isNot: "is not",
  contains: "contains",
  notContains: "does not contain",
  startsWith: "starts with",
  endsWith: "ends with",
  isEmpty: "is empty",
  isNotEmpty: "is not empty",
  gt: "after",
  lt: "before",
  gte: "on or after",
  lte: "on or before",
  between: "between",
  notBetween: "not between",
} as const;
export type Operator = keyof typeof OPERATORS;
const operatorKeys = Object.keys(OPERATORS) as [Operator, ...Operator[]];

const TEXT_OPS: Operator[] = ["is", "isNot", "contains", "notContains", "startsWith", "endsWith", "isEmpty", "isNotEmpty"];
const DATE_OPS: Operator[] = ["is", "isNot", "gt", "lt", "gte", "lte", "between", "notBetween", "isEmpty", "isNotEmpty"];
/** Phase 223: the reference's number operators, the same as a date's in other words. */
export const NUMBER_OPS: Operator[] = ["is", "isNot", "gt", "lt", "gte", "lte", "between", "notBetween", "isEmpty", "isNotEmpty"];

/** Phase 223: how a number column words the comparisons that a date words as after and before. */
const NUMBER_WORDS: Partial<Record<Operator, string>> = { gt: "greater than", lt: "less than", gte: "greater than or equal to", lte: "less than or equal to" };
/** An operator in words, for a number column or any other. */
export const operatorLabel = (op: Operator, number = false) => (number ? (NUMBER_WORDS[op] ?? OPERATORS[op]) : OPERATORS[op]);
/** The operators that take two values (a range, in either order). */
export const isRangeOperator = (op: Operator) => op === "between" || op === "notBetween";

const cents = (x: number) => Math.round(x * 100) / 100;

/**
 * Phase 226: whether a number worked out for a record meets a number condition, as the database
 * filter of a stored number does (`numberWhere`): to the cent, a range in either order. Values that
 * are not numbers match nothing. Phase 227: a record without the number (null) is empty, and "is not"
 * and "not between" keep it, as they keep an empty stored number.
 */
export function numberMatches(value: number | null, op: Operator, values: string[]): boolean {
  if (op === "isEmpty") return value === null;
  if (op === "isNotEmpty") return value !== null;
  if (value === null) return op === "isNot" || op === "notBetween";
  const v = cents(value);
  const [a, b] = [Number(values[0]), Number(values[1])];
  if (!Number.isFinite(a)) return false;
  switch (op) {
    case "is":
      return v === cents(a);
    case "isNot":
      return v !== cents(a);
    case "gt":
      return v > a;
    case "lt":
      return v < a;
    case "gte":
      return v >= a;
    case "lte":
      return v <= a;
    case "between":
    case "notBetween": {
      if (!Number.isFinite(b)) return false;
      const inside = v >= Math.min(a, b) && v <= Math.max(a, b);
      return op === "between" ? inside : !inside;
    }
    default:
      return false;
  }
}

/** An additional field of the list's module, by its key: `cf.<key>`. */
export const CUSTOM_FIELD = /^cf\.[a-z][a-z0-9_]{0,39}$/;
export const isCustomField = (f: string) => CUSTOM_FIELD.test(f);

/**
 * How an additional field keeps its value (the shared custom field parser): text, a day (Phase 264:
 * yyyy-mm-dd text, compared as days), one option key, a list of option keys, a JSON number, or
 * `true` when ticked.
 */
export type CustomKind = "text" | "date" | "choice" | "multi" | "number" | "flag";
/** The module's active additional fields, by key. */
export type CustomKinds = Readonly<Record<string, CustomKind>>;

/** The operators an additional field takes. */
export function customOperators(kind: CustomKind): Operator[] {
  switch (kind) {
    case "text":
      return TEXT_OPS;
    case "date":
      // Phase 264: a date field takes a date column's operators, days and periods.
      return DATE_OPS;
    case "flag":
      return ["is"];
    case "number":
      // Phase 223: compared as numbers, as the reference's number fields are.
      return NUMBER_OPS;
    default:
      return ["is", "isNot", "isEmpty", "isNotEmpty"];
  }
}

/**
 * Phase 264: the text operators a date field took before it compared days. A saved view keeps them
 * (they still match the text), so it filters as before; the builder no longer offers them.
 */
export const LEGACY_DATE_TEXT_OPS: Operator[] = ["contains", "notContains", "startsWith", "endsWith"];

/** The operators a column takes (the reference's, in plain words). */
export function operatorsFor(field: CriteriaField | undefined): Operator[] {
  if (!field) return TEXT_OPS; // additional fields: see customOperators
  switch (field.kind) {
    case "text":
      return field.nullable === false ? TEXT_OPS.filter((o) => o !== "isEmpty" && o !== "isNotEmpty") : TEXT_OPS;
    case "date":
      return field.nullable === false ? DATE_OPS.filter((o) => o !== "isEmpty" && o !== "isNotEmpty") : DATE_OPS;
    case "number":
      return field.nullable === false ? NUMBER_OPS.filter((o) => o !== "isEmpty" && o !== "isNotEmpty") : NUMBER_OPS;
    case "worked":
      // A purchase order's totals are 0 at least: no empty test. Phase 227: a project's actual hours
      // and cost are empty until time is logged.
      return field.nullable ? NUMBER_OPS : NUMBER_OPS.filter((o) => o !== "isEmpty" && o !== "isNotEmpty");
    case "ref":
      return field.nullable === false ? ["is", "isNot"] : ["is", "isNot", "isEmpty", "isNotEmpty"];
    case "choice":
    case "rule":
      return ["is", "isNot"];
    case "flag":
      return ["is"];
  }
}

export const needsValue = (op: Operator) => op !== "isEmpty" && op !== "isNotEmpty";

/** Relative periods a date condition can name instead of a day (the reference's list). */
export const PERIODS = {
  today: "Today",
  yesterday: "Yesterday",
  this_week: "This week",
  last_week: "Last week",
  this_month: "This month",
  last_month: "Last month",
  this_quarter: "This quarter",
  last_quarter: "Last quarter",
  this_year: "This year",
  last_year: "Last year",
  last_7_days: "Last 7 days",
  last_30_days: "Last 30 days",
  last_90_days: "Last 90 days",
} as const;
export type Period = keyof typeof PERIODS;
export const isPeriod = (v: string): v is Period => Object.hasOwn(PERIODS, v);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export type Clock = { now: Date; zone: string; /** 1 = Monday ... 7 = Sunday */ firstWeekday: number };

/**
 * The span a date value names, from its start to the start of the next day (or period). A day is
 * yyyy-mm-dd in the desk's time zone; "Last N days" are today and the N - 1 days before it, as the
 * request list counts them. Null for anything else.
 */
export function dateSpan(value: string, clock: Clock): { start: Date; end: Date } | null {
  const today = DateTime.fromJSDate(clock.now, { zone: clock.zone }).startOf("day");
  const span = (a: DateTime, b: DateTime) => ({ start: a.toJSDate(), end: b.toJSDate() });
  if (DAY.test(value)) {
    const d = DateTime.fromISO(value, { zone: clock.zone });
    return d.isValid ? span(d.startOf("day"), d.startOf("day").plus({ days: 1 })) : null;
  }
  if (!isPeriod(value)) return null;
  const week = today.minus({ days: (today.weekday - clock.firstWeekday + 7) % 7 });
  const month = today.startOf("month");
  const quarter = today.startOf("quarter");
  const year = today.startOf("year");
  switch (value) {
    case "today":
      return span(today, today.plus({ days: 1 }));
    case "yesterday":
      return span(today.minus({ days: 1 }), today);
    case "this_week":
      return span(week, week.plus({ weeks: 1 }));
    case "last_week":
      return span(week.minus({ weeks: 1 }), week);
    case "this_month":
      return span(month, month.plus({ months: 1 }));
    case "last_month":
      return span(month.minus({ months: 1 }), month);
    case "this_quarter":
      return span(quarter, quarter.plus({ quarters: 1 }));
    case "last_quarter":
      return span(quarter.minus({ quarters: 1 }), quarter);
    case "this_year":
      return span(year, year.plus({ years: 1 }));
    case "last_year":
      return span(year.minus({ years: 1 }), year);
    case "last_7_days":
      return span(today.minus({ days: 6 }), today.plus({ days: 1 }));
    case "last_30_days":
      return span(today.minus({ days: 29 }), today.plus({ days: 1 }));
    case "last_90_days":
      return span(today.minus({ days: 89 }), today.plus({ days: 1 }));
  }
}

/**
 * Phase 264: the days a date value names, for a field that keeps days as yyyy-mm-dd text: the first
 * day and the day after the last (exclusive), in the desk's time zone. Null for anything else.
 */
export function daySpan(value: string, clock: Clock): { from: string; to: string } | null {
  const s = dateSpan(value, clock);
  if (!s) return null;
  const day = (d: Date) => DateTime.fromJSDate(d, { zone: clock.zone }).toISODate()!;
  return { from: day(s.start), to: day(s.end) };
}

const text = z.string().trim().max(200);
export const ConditionSchema = z.object({
  field: z.string().max(60),
  operator: z.enum(operatorKeys),
  value: z.union([text, z.array(text).max(50)]).optional(),
});
export const CriteriaSchema = z.object({
  match: z.enum(["all", "any"]).default("all"),
  conditions: z.array(ConditionSchema).max(20).default([]),
});
export type Condition = z.infer<typeof ConditionSchema>;
export type Criteria = z.infer<typeof CriteriaSchema>;

const valuesOf = (v: Condition["value"]) => (Array.isArray(v) ? v : v === undefined || v === "" ? [] : [v]).filter(Boolean);

/** Whether a condition can be used as it stands: a known column, its operator, and a value when one is needed. */
export function conditionProblem(c: Condition, fields: FieldCatalogue, custom: CustomKinds): string | null {
  const kind = isCustomField(c.field) && Object.hasOwn(custom, c.field.slice(3)) ? custom[c.field.slice(3)] : undefined;
  if (isCustomField(c.field) ? !kind : !Object.hasOwn(fields, c.field)) return "That column is not on this list.";
  const field = kind ? undefined : fields[c.field];
  const allowed = kind ? [...customOperators(kind), ...(kind === "date" ? LEGACY_DATE_TEXT_OPS : [])] : operatorsFor(field);
  if (!allowed.includes(c.operator)) return "That operator does not apply to the column.";
  if (!needsValue(c.operator)) return null;
  const vs = valuesOf(c.value);
  if (!vs.length) return "Enter a value.";
  // Phase 264: a date field compares days or periods; "is" and "is not" may still name plain text
  // (from before), and its old text operators any text.
  if (kind === "date" && !LEGACY_DATE_TEXT_OPS.includes(c.operator) && !(c.operator === "is" || c.operator === "isNot")) {
    const want = isRangeOperator(c.operator) ? 2 : 1;
    if (vs.length !== want || vs.some((v) => !DAY.test(v) && !isPeriod(v))) return want === 2 ? "Pick both dates." : "Pick a date or a period.";
    return null;
  }
  if (kind === "number" || field?.kind === "number" || field?.kind === "worked") {
    // Phase 223: a number, or two for a range (in either order).
    const want = isRangeOperator(c.operator) ? 2 : 1;
    if (vs.length !== want) return want === 2 ? "Enter both numbers." : "Enter a number.";
    if (vs.some((v) => v.trim() === "" || !Number.isFinite(Number(v)))) return want === 2 ? "Enter both numbers." : "Enter a number.";
    // A whole-number column (hours) takes whole numbers only.
    if (field?.kind === "number" && field.integer && vs.some((v) => !Number.isInteger(Number(v)))) return "Enter a whole number.";
    return null;
  }
  if (kind === "flag" && !["true", "false"].includes(vs[0])) return "Pick ticked or not ticked.";
  if (field?.kind === "date") {
    const want = c.operator === "between" || c.operator === "notBetween" ? 2 : 1;
    if (vs.length !== want || vs.some((v) => !DAY.test(v) && !isPeriod(v))) return want === 2 ? "Pick both dates." : "Pick a date or a period.";
  }
  if (field?.kind === "flag" && !["true", "false"].includes(vs[0])) return "Pick yes or no.";
  return null;
}

/**
 * Reads conditions from JSON (the address or a saved view): anything malformed is dropped, so a
 * stale or hand-made view filters by what is still valid. `dropped` counts what was left out.
 */
export function parseCriteria(raw: unknown, fields: FieldCatalogue, custom: CustomKinds): { criteria: Criteria; dropped: number } {
  let json = raw;
  if (typeof raw === "string") {
    try {
      json = JSON.parse(raw);
    } catch {
      return { criteria: { match: "all", conditions: [] }, dropped: 0 };
    }
  }
  const parsed = CriteriaSchema.safeParse(json);
  if (!parsed.success) return { criteria: { match: "all", conditions: [] }, dropped: 1 };
  const kept = parsed.data.conditions.filter((c) => conditionProblem(c, fields, custom) === null);
  return { criteria: { match: parsed.data.match, conditions: kept }, dropped: parsed.data.conditions.length - kept.length };
}

/** The address parameter for conditions applied without saving. */
export const CRITERIA_PARAM = "cv";
export const criteriaParam = (criteria: Criteria) => JSON.stringify(criteria);
