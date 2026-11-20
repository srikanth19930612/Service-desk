// Custom view conditions as a database filter (server only: it names Prisma's JSON null).
import { Prisma } from "@/generated/prisma/client";
import { DAY_CEIL, DAY_FLOOR } from "@/lib/calendar-day";
import { dateSpan, daySpan, isCustomField, type Clock, type Condition, type Criteria, type CustomKind, type CustomKinds, type DateVia, type FieldCatalogue, type Operator, type Where } from "./record-criteria";

const valuesOf = (v: Condition["value"]) => (Array.isArray(v) ? v : v === undefined || v === "" ? [] : [v]).filter(Boolean);

/** A filter on a path such as ["title"] or ["requester", "name"]. */
function onPath(path: string[], filter: unknown): Where {
  return path.reduceRight<unknown>((inner, key) => ({ [key]: inner }), filter) as Where;
}

function textWhere(path: string[], op: Operator, v: string, nullable: boolean): Where {
  const i = { mode: "insensitive" as const };
  const at = (f: unknown) => onPath(path, f);
  // A relation's text (["requester", "name"]) is empty when the relation is.
  const empty = path.length > 1 ? { [path[0]]: null } : { OR: [{ [path[0]]: null }, { [path[0]]: "" }] };
  switch (op) {
    case "is":
      return at({ equals: v, ...i });
    case "isNot":
      return nullable ? { OR: [{ NOT: at({ equals: v, ...i }) }, empty] } : { NOT: at({ equals: v, ...i }) };
    case "contains":
      return at({ contains: v, ...i });
    case "notContains":
      return nullable ? { OR: [{ NOT: at({ contains: v, ...i }) }, empty] } : { NOT: at({ contains: v, ...i }) };
    case "startsWith":
      return at({ startsWith: v, ...i });
    case "endsWith":
      return at({ endsWith: v, ...i });
    case "isEmpty":
      return empty;
    case "isNotEmpty":
      return { NOT: empty };
    default:
      return {};
  }
}

function dateWhere(column: string, op: Operator, vs: string[], clock: Clock, via?: DateVia): Where {
  // A record "has" a date when its own column holds it, or (via) when the related row holds it. A
  // record without that row has no date, as one with the row's date empty.
  const has = (f: unknown): Where => (via ? { [via.relation]: { some: { ...via.match, [column]: f } } } : { [column]: f });
  // Records whose date is not inside `f`, including those with no date: "is not" and "not between"
  // keep them, as "is not" does elsewhere.
  const lacks = (f: unknown): Where => (via ? { [via.relation]: { none: { ...via.match, [column]: f } } } : { OR: [{ NOT: { [column]: f } }, { [column]: null }] });
  if (op === "isEmpty") return via ? lacks({ not: null }) : { [column]: null };
  if (op === "isNotEmpty") return via ? has({ not: null }) : { NOT: { [column]: null } };
  const a = dateSpan(vs[0] ?? "", clock);
  if (!a) return { id: { in: [] } };
  switch (op) {
    case "is":
      return has({ gte: a.start, lt: a.end });
    case "isNot":
      return lacks({ gte: a.start, lt: a.end });
    case "gt":
      return has({ gte: a.end });
    case "lt":
      return has({ lt: a.start });
    case "gte":
      return has({ gte: a.start });
    case "lte":
      return has({ lt: a.end });
    case "between":
    case "notBetween": {
      const b = dateSpan(vs[1] ?? "", clock);
      if (!b) return { id: { in: [] } };
      // Either order: from the earlier start to the later end.
      const start = a.start < b.start ? a.start : b.start;
      const end = a.end > b.end ? a.end : b.end;
      return op === "between" ? has({ gte: start, lt: end }) : lacks({ gte: start, lt: end });
    }
    default:
      return {};
  }
}

/** Phase 223: two numbers of a range as low and high, whichever was given first; null if either is not one. */
function rangeOf(vs: string[]): [number, number] | null {
  const [a, b] = [Number(vs[0]), Number(vs[1])];
  if (vs.length < 2 || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  return a <= b ? [a, b] : [b, a];
}

/**
 * Phase 223: a number column. "Is not" and "not between" keep records with no number, as "is not"
 * does for the other columns; between takes both ends, in either order.
 */
function numberWhere(column: string, op: Operator, vs: string[], nullable: boolean): Where {
  const at = (f: unknown): Where => ({ [column]: f });
  const orEmpty = (w: Where): Where => (nullable ? { OR: [w, { [column]: null }] } : w);
  if (op === "isEmpty") return at(null);
  if (op === "isNotEmpty") return { NOT: at(null) };
  if (op === "between" || op === "notBetween") {
    const r = rangeOf(vs);
    if (!r) return { id: { in: [] } };
    return op === "between" ? at({ gte: r[0], lte: r[1] }) : orEmpty({ OR: [at({ lt: r[0] }), at({ gt: r[1] })] });
  }
  const n = Number(vs[0]);
  if (!Number.isFinite(n)) return { id: { in: [] } };
  switch (op) {
    case "is":
      return at({ equals: n });
    case "isNot":
      return orEmpty({ NOT: at({ equals: n }) });
    case "gt":
    case "lt":
    case "gte":
    case "lte":
      return at({ [op]: n });
    default:
      return {};
  }
}

/**
 * Phase 264: a date additional field (yyyy-mm-dd text) against a day or a period, as a date column
 * is compared: the period's days from the first to the day after the last. Text bounds meet only
 * text, and yyyy-mm-dd sorts as the days do; a one-sided comparison also keeps to the days' bounds,
 * so an emptied value ("") is never before and other text never after. "Is not" and "not between"
 * keep records without a day. Null when the values are not days or periods (left to the text path).
 */
function customDayWhere(path: string[], op: Operator, vs: string[], clock: Clock, notOrBlank: (w: Where) => Where): Where | null {
  if (op !== "is" && op !== "isNot" && op !== "gt" && op !== "lt" && op !== "gte" && op !== "lte" && op !== "between" && op !== "notBetween") return null;
  const a = daySpan(vs[0] ?? "", clock);
  if (!a) return null;
  const at = (f: object): Where => ({ customFields: { path, ...f } });
  const within = (from: string, to: string): Where => ({ AND: [at({ gte: from }), at({ lt: to })] });
  switch (op) {
    case "is":
      return within(a.from, a.to);
    case "isNot":
      return notOrBlank(within(a.from, a.to));
    case "gt":
      return { AND: [at({ gte: a.to }), at({ lte: DAY_CEIL })] };
    case "lt":
      return { AND: [at({ lt: a.from }), at({ gte: DAY_FLOOR })] };
    case "gte":
      return { AND: [at({ gte: a.from }), at({ lte: DAY_CEIL })] };
    case "lte":
      return { AND: [at({ lt: a.to }), at({ gte: DAY_FLOOR })] };
    default: {
      const b = daySpan(vs[1] ?? "", clock);
      if (!b) return { id: { in: [] } };
      // Either order: from the earlier first day to the later end.
      const w = within(a.from < b.from ? a.from : b.from, a.to > b.to ? a.to : b.to);
      return op === "between" ? w : notOrBlank(w);
    }
  }
}

/**
 * An additional field (customFields JSON), by how its value is kept: text matches on the text, an
 * option key is equal, a multi-select holds the key, a number is equal as a number, a ticked box is
 * `true` (an unticked one has no value).
 */
function customWhere(key: string, kind: CustomKind, op: Operator, vs: string[], clock: Clock): Where {
  const path = [key];
  const v = vs[0] ?? "";
  // Never filled (no such key, read as null) or emptied, as the request conditions read it.
  const blank = { OR: [{ customFields: { path, equals: "" } }, { customFields: { path, equals: Prisma.AnyNull } }, { customFields: { path, equals: [] } }] };
  // A record without the value compares as unknown, which NOT alone would leave out: "is not"
  // and "not ticked" keep it, as "is not" does for the other columns.
  const notOrBlank = (w: Where): Where => ({ OR: [{ NOT: w }, blank] });
  if (kind === "date") {
    const dated = customDayWhere(path, op, vs, clock, notOrBlank);
    if (dated) return dated;
    // Otherwise text, as before Phase 264: an old view's "contains", or "is" naming plain text.
  }
  // Phase 223: a number field compared as a number (JSON numbers; a value kept as text never matches).
  if (kind === "number" && (op === "gt" || op === "lt" || op === "gte" || op === "lte")) {
    const n = Number(v);
    return Number.isFinite(n) ? { customFields: { path, [op]: n } } : { id: { in: [] } };
  }
  if (kind === "number" && (op === "between" || op === "notBetween")) {
    const r = rangeOf(vs);
    if (!r) return { id: { in: [] } };
    const inside = { AND: [{ customFields: { path, gte: r[0] } }, { customFields: { path, lte: r[1] } }] };
    return op === "between" ? inside : notOrBlank(inside);
  }
  if (kind === "flag") {
    const ticked = { customFields: { path, equals: true } };
    return v === "true" ? ticked : notOrBlank(ticked);
  }
  const holds =
    kind === "multi"
      ? { customFields: { path, array_contains: [v] } }
      : kind === "number"
        ? Number.isFinite(Number(v))
          ? { customFields: { path, equals: Number(v) } }
          : { id: { in: [] } }
        : { customFields: { path, equals: v } };
  switch (op) {
    case "is":
      return holds;
    case "isNot":
      return notOrBlank(holds);
    case "contains":
      return { customFields: { path, string_contains: v } };
    case "notContains":
      return notOrBlank({ customFields: { path, string_contains: v } });
    case "startsWith":
      return { customFields: { path, string_starts_with: v } };
    case "endsWith":
      return { customFields: { path, string_ends_with: v } };
    case "isEmpty":
      return blank;
    case "isNotEmpty":
      return { NOT: blank };
    default:
      return {};
  }
}

/**
 * Phase 266: a choice held by each row of a to-many relation (a purchase order's lines, each with its
 * own cost center). A row without one has the record's own `fallback` (a line "Same as the order"), and
 * a record without rows has none. "Is" when some row has one of the values; "is not" when none has,
 * which keeps records with no rows or no values, as "is not" keeps empty values elsewhere; "is empty"
 * when no row has a value, "is not empty" when some row has.
 */
function manyRefWhere(relation: string, column: string, op: Operator, vs: string[], fallback?: string): Where {
  const some = (f: unknown): Where => ({ [relation]: { some: { [column]: f } } });
  // A row of its own with one of the values, or a row without one on a record whose own is one. The
  // record's own is tested as set first, so a record without one makes that branch false, not unknown
  // (unknown would stay unknown under NOT, and "is not" would lose the record).
  const holds = (f: unknown): Where => (fallback ? { OR: [some(f), { AND: [{ [fallback]: { not: null } }, { [fallback]: f }, some(null)] }] } : some(f));
  switch (op) {
    case "is":
      return holds({ in: vs });
    case "isNot":
      return { NOT: holds({ in: vs }) };
    case "isEmpty":
      return { NOT: holds({ not: null }) };
    case "isNotEmpty":
      return holds({ not: null });
    default:
      return {};
  }
}

/**
 * The records a worked-out condition matches, which the list looks up before it filters (Phase 226:
 * custom-view-worked.ts). Without them, a worked-out condition matches nothing.
 */
export type WorkedMatches = (c: Condition) => string[] | undefined;

/** One condition as a filter. Conditions are checked (`parseCriteria`) before they get here. */
export function conditionWhere(c: Condition, fields: FieldCatalogue, clock: Clock, custom: CustomKinds = {}, worked?: WorkedMatches): Where {
  const vs = valuesOf(c.value);
  if (isCustomField(c.field)) return customWhere(c.field.slice(3), custom[c.field.slice(3)] ?? "text", c.operator, vs, clock);
  const field = fields[c.field];
  switch (field.kind) {
    case "text":
      return textWhere(field.path, c.operator, vs[0] ?? "", field.nullable !== false);
    case "date":
      return dateWhere(field.column, c.operator, vs, clock, field.via);
    case "number":
      return numberWhere(field.column, c.operator, vs, field.nullable !== false);
    case "worked":
      return { id: { in: worked?.(c) ?? [] } };
    case "flag":
      return { [field.column]: vs[0] === "true" };
    case "rule": {
      const any = { OR: vs.map(field.where) };
      return c.operator === "isNot" ? { NOT: any } : any;
    }
    case "ref":
    case "choice": {
      if (field.kind === "ref" && field.many) return manyRefWhere(field.many, field.column, c.operator, vs, field.fallback);
      const nullable = field.kind === "ref" && field.nullable !== false;
      switch (c.operator) {
        case "is":
          return { [field.column]: { in: vs } };
        case "isNot":
          return nullable ? { OR: [{ [field.column]: { notIn: vs } }, { [field.column]: null }] } : { [field.column]: { notIn: vs } };
        case "isEmpty":
          return { [field.column]: null };
        case "isNotEmpty":
          return { NOT: { [field.column]: null } };
        default:
          return {};
      }
    }
  }
}

/** All the conditions (match all) or any of them; no conditions filter nothing. */
export function criteriaWhere(criteria: Criteria, fields: FieldCatalogue, clock: Clock, custom: CustomKinds = {}, worked?: WorkedMatches): Where {
  if (!criteria.conditions.length) return {};
  const parts = criteria.conditions.map((c) => conditionWhere(c, fields, clock, custom, worked));
  return criteria.match === "any" ? { OR: parts } : { AND: parts };
}
