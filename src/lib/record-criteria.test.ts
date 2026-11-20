// Phase 173: custom view conditions on the change and release lists.
import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { APPROVED_CHANGE } from "./changes/list";
import { CHANGE_CRITERIA, RELEASE_CRITERIA } from "./custom-view-catalogues";
import { conditionProblem, customOperators, dateSpan, daySpan, isRangeOperator, numberMatches, operatorLabel, operatorsFor, parseCriteria, type Clock, type Condition, type CustomKinds } from "./record-criteria";
import { conditionWhere, criteriaWhere } from "./record-criteria-where";

const zone = "Asia/Kolkata";
// Thursday 12 November 2026, 15:30 in Kolkata.
const clock: Clock = { now: new Date("2026-11-12T10:00:00Z"), zone, firstWeekday: 1 };
const at = (iso: string) => new Date(iso);
const span = (v: string, c: Clock = clock) => {
  const s = dateSpan(v, c);
  return s && { start: s.start.toISOString(), end: s.end.toISOString() };
};
const custom: CustomKinds = { impact_area: "text", hours: "number", urgent: "flag", areas: "multi", region: "choice" };

describe("date values", () => {
  it("name a whole day in the desk's time zone", () => {
    expect(span("2026-11-12")).toEqual({ start: "2026-11-11T18:30:00.000Z", end: "2026-11-12T18:30:00.000Z" });
    expect(span("today")).toEqual(span("2026-11-12"));
    expect(span("yesterday")).toEqual(span("2026-11-11"));
    expect(span("2026-02-30")).toBeNull();
    expect(span("next_week")).toBeNull();
  });

  it("start weeks on the desk's first weekday", () => {
    expect(span("this_week")).toEqual({ start: "2026-11-08T18:30:00.000Z", end: "2026-11-15T18:30:00.000Z" }); // Mon 9 to Mon 16
    expect(span("this_week", { ...clock, firstWeekday: 7 })).toEqual({ start: "2026-11-07T18:30:00.000Z", end: "2026-11-14T18:30:00.000Z" }); // Sun 8 to Sun 15
    expect(span("last_week")).toEqual({ start: "2026-11-01T18:30:00.000Z", end: "2026-11-08T18:30:00.000Z" });
  });

  it("count months, quarters and years whole, across the year's turn", () => {
    const jan = { ...clock, now: at("2027-01-15T06:00:00Z") };
    expect(span("last_month", jan)).toEqual({ start: "2026-11-30T18:30:00.000Z", end: "2026-12-31T18:30:00.000Z" });
    expect(span("this_quarter", jan)).toEqual({ start: "2026-12-31T18:30:00.000Z", end: "2027-03-31T18:30:00.000Z" });
    expect(span("last_quarter", jan)).toEqual({ start: "2026-09-30T18:30:00.000Z", end: "2026-12-31T18:30:00.000Z" });
    expect(span("last_year", jan)).toEqual({ start: "2025-12-31T18:30:00.000Z", end: "2026-12-31T18:30:00.000Z" });
    expect(span("this_month")).toEqual({ start: "2026-10-31T18:30:00.000Z", end: "2026-11-30T18:30:00.000Z" });
  });

  it("count the last N days with today", () => {
    expect(span("last_7_days")).toEqual({ start: "2026-11-05T18:30:00.000Z", end: "2026-11-12T18:30:00.000Z" });
    expect(span("last_30_days")?.start).toBe("2026-10-13T18:30:00.000Z");
    expect(span("last_90_days")?.start).toBe("2026-08-14T18:30:00.000Z");
  });
});

describe("operators", () => {
  it("follow the column's kind, as the reference offers them", () => {
    expect(operatorsFor(CHANGE_CRITERIA.title)).toEqual(["is", "isNot", "contains", "notContains", "startsWith", "endsWith"]);
    expect(operatorsFor(CHANGE_CRITERIA.description)).toContain("isEmpty");
    expect(operatorsFor(CHANGE_CRITERIA.priorityId)).toEqual(["is", "isNot", "isEmpty", "isNotEmpty"]);
    expect(operatorsFor(CHANGE_CRITERIA.statusId)).toEqual(["is", "isNot"]);
    expect(operatorsFor(CHANGE_CRITERIA.scheduledStart)).toEqual(["is", "isNot", "gt", "lt", "gte", "lte", "between", "notBetween", "isEmpty", "isNotEmpty"]);
    expect(operatorsFor(CHANGE_CRITERIA.createdAt)).not.toContain("isEmpty");
    expect(operatorsFor(CHANGE_CRITERIA.retrospective)).toEqual(["is"]);
    expect(customOperators("text")).toContain("contains");
    // Phase 223: number fields are compared as numbers, as the reference's are.
    expect(customOperators("number")).toEqual(["is", "isNot", "gt", "lt", "gte", "lte", "between", "notBetween", "isEmpty", "isNotEmpty"]);
    expect(customOperators("choice")).toEqual(["is", "isNot", "isEmpty", "isNotEmpty"]);
    expect(customOperators("flag")).toEqual(["is"]);
  });

  it("word the comparisons for numbers as the reference does (Phase 223)", () => {
    expect(operatorLabel("gt", true)).toBe("greater than");
    expect(operatorLabel("lte", true)).toBe("less than or equal to");
    expect(operatorLabel("between", true)).toBe("between");
    expect(operatorLabel("gt")).toBe("after");
    expect(isRangeOperator("notBetween")).toBe(true);
    expect(isRangeOperator("gte")).toBe(false);
  });
});

describe("conditions read from an address or a saved view", () => {
  const ok = (c: Condition) => conditionProblem(c, CHANGE_CRITERIA, custom);
  it("are checked against the list's columns", () => {
    expect(ok({ field: "title", operator: "contains", value: "web" })).toBeNull();
    expect(ok({ field: "number", operator: "is", value: "1" })).toMatch(/not on this list/);
    expect(ok({ field: "engineerId", operator: "is", value: ["u"] })).toMatch(/not on this list/); // a release column
    expect(ok({ field: "title", operator: "gt", value: "x" })).toMatch(/operator/);
    expect(ok({ field: "priorityId", operator: "is", value: [] })).toMatch(/value/);
    expect(ok({ field: "priorityId", operator: "isEmpty" })).toBeNull();
    expect(ok({ field: "createdAt", operator: "between", value: ["2026-11-01"] })).toMatch(/both dates/);
    expect(ok({ field: "createdAt", operator: "is", value: "soon" })).toMatch(/date or a period/);
    expect(ok({ field: "retrospective", operator: "is", value: "maybe" })).toMatch(/yes or no/);
    expect(ok({ field: "cf.impact_area", operator: "contains", value: "north" })).toBeNull();
    expect(ok({ field: "cf.gone", operator: "contains", value: "north" })).toMatch(/not on this list/);
    // Additional fields by how they keep their value.
    expect(ok({ field: "cf.hours", operator: "contains", value: "4" })).toMatch(/operator/);
    expect(ok({ field: "cf.hours", operator: "is", value: "four" })).toMatch(/number/);
    expect(ok({ field: "cf.hours", operator: "is", value: "4.5" })).toBeNull();
    // Phase 223: comparisons and ranges of numbers.
    expect(ok({ field: "cf.hours", operator: "gte", value: "-2" })).toBeNull();
    expect(ok({ field: "cf.hours", operator: "between", value: ["10", "2"] })).toBeNull();
    expect(ok({ field: "cf.hours", operator: "between", value: ["2"] })).toMatch(/both numbers/);
    expect(ok({ field: "cf.hours", operator: "notBetween", value: ["2", "lots"] })).toMatch(/both numbers/);
    expect(ok({ field: "cf.hours", operator: "lt", value: ["2", "3"] })).toMatch(/a number/);
    expect(ok({ field: "cf.region", operator: "gt", value: "west" })).toMatch(/operator/);
    expect(ok({ field: "cf.urgent", operator: "is", value: "maybe" })).toMatch(/ticked/);
    expect(ok({ field: "cf.urgent", operator: "isNot", value: "true" })).toMatch(/operator/);
  });

  it("leave out what is broken and say how much", () => {
    const raw = JSON.stringify({
      match: "any",
      conditions: [
        { field: "title", operator: "contains", value: "web" },
        { field: "cf.gone", operator: "is", value: "x" },
        { field: "priorityId", operator: "contains", value: "x" },
      ],
    });
    const { criteria, dropped } = parseCriteria(raw, CHANGE_CRITERIA, custom);
    expect(criteria).toEqual({ match: "any", conditions: [{ field: "title", operator: "contains", value: "web" }] });
    expect(dropped).toBe(2);
  });

  it("refuse malformed or oversized input as a whole", () => {
    expect(parseCriteria("{not json", CHANGE_CRITERIA, custom)).toEqual({ criteria: { match: "all", conditions: [] }, dropped: 0 });
    const many = { conditions: Array.from({ length: 21 }, () => ({ field: "title", operator: "contains", value: "a" })) };
    expect(parseCriteria(many, CHANGE_CRITERIA, custom).criteria.conditions).toEqual([]);
    const long = { conditions: [{ field: "title", operator: "contains", value: "x".repeat(201) }] };
    expect(parseCriteria(long, CHANGE_CRITERIA, custom).dropped).toBe(1);
  });
});

describe("filters", () => {
  const w = (c: Condition) => conditionWhere(c, CHANGE_CRITERIA, clock, custom);
  const today = dateSpan("today", clock)!;

  it("match text in any case, a person by name, and keep empty values for 'is not'", () => {
    expect(w({ field: "title", operator: "contains", value: "Web" })).toEqual({ title: { contains: "Web", mode: "insensitive" } });
    expect(w({ field: "title", operator: "notContains", value: "Web" })).toEqual({ NOT: { title: { contains: "Web", mode: "insensitive" } } });
    expect(w({ field: "description", operator: "isNot", value: "x" })).toEqual({
      OR: [{ NOT: { description: { equals: "x", mode: "insensitive" } } }, { OR: [{ description: null }, { description: "" }] }],
    });
    expect(w({ field: "requester", operator: "startsWith", value: "Ann" })).toEqual({ requester: { name: { startsWith: "Ann", mode: "insensitive" } } });
    expect(w({ field: "requester", operator: "isEmpty" })).toEqual({ requester: null });
  });

  it("pick records by id, any of the values", () => {
    expect(w({ field: "priorityId", operator: "is", value: ["p1", "p2"] })).toEqual({ priorityId: { in: ["p1", "p2"] } });
    expect(w({ field: "priorityId", operator: "isNot", value: ["p1"] })).toEqual({ OR: [{ priorityId: { notIn: ["p1"] } }, { priorityId: null }] });
    expect(w({ field: "statusId", operator: "isNot", value: ["s1"] })).toEqual({ statusId: { notIn: ["s1"] } });
    expect(w({ field: "stage", operator: "is", value: ["cab"] })).toEqual({ stage: { in: ["cab"] } });
    expect(w({ field: "retrospective", operator: "is", value: "false" })).toEqual({ retrospective: false });
    expect(w({ field: "approval", operator: "is", value: ["approved"] })).toEqual({ OR: [APPROVED_CHANGE] });
    expect(w({ field: "approval", operator: "isNot", value: ["approved"] })).toEqual({ NOT: { OR: [APPROVED_CHANGE] } });
  });

  it("read dates as whole days: after means after the day ends, before means before it starts", () => {
    expect(w({ field: "scheduledStart", operator: "is", value: "today" })).toEqual({ scheduledStart: { gte: today.start, lt: today.end } });
    expect(w({ field: "scheduledStart", operator: "gt", value: "today" })).toEqual({ scheduledStart: { gte: today.end } });
    expect(w({ field: "scheduledStart", operator: "lt", value: "today" })).toEqual({ scheduledStart: { lt: today.start } });
    expect(w({ field: "scheduledStart", operator: "gte", value: "today" })).toEqual({ scheduledStart: { gte: today.start } });
    expect(w({ field: "scheduledStart", operator: "lte", value: "today" })).toEqual({ scheduledStart: { lt: today.end } });
    expect(w({ field: "completedAt", operator: "isEmpty" })).toEqual({ completedAt: null });
  });

  it("take a range either way round, and keep undated records out of 'between' only", () => {
    const a = dateSpan("2026-11-01", clock)!;
    const b = dateSpan("2026-11-05", clock)!;
    const inside = { createdAt: { gte: a.start, lt: b.end } };
    expect(w({ field: "createdAt", operator: "between", value: ["2026-11-05", "2026-11-01"] })).toEqual(inside);
    expect(w({ field: "createdAt", operator: "notBetween", value: ["2026-11-01", "2026-11-05"] })).toEqual({ OR: [{ NOT: inside }, { createdAt: null }] });
  });

  it("test additional fields as they keep their value", () => {
    expect(w({ field: "cf.impact_area", operator: "is", value: "north" })).toEqual({ customFields: { path: ["impact_area"], equals: "north" } });
    expect(w({ field: "cf.impact_area", operator: "contains", value: "or" })).toEqual({ customFields: { path: ["impact_area"], string_contains: "or" } });
    expect(w({ field: "cf.region", operator: "is", value: "west" })).toEqual({ customFields: { path: ["region"], equals: "west" } });
    expect(w({ field: "cf.areas", operator: "is", value: "lab" })).toEqual({ customFields: { path: ["areas"], array_contains: ["lab"] } });
    // Numbers are kept as numbers and ticked boxes as true (an unticked box has no value), and
    // "is not" keeps records without a value.
    const blank = (k: string) => ({ OR: [{ customFields: { path: [k], equals: "" } }, { customFields: { path: [k], equals: Prisma.AnyNull } }, { customFields: { path: [k], equals: [] } }] });
    expect(w({ field: "cf.hours", operator: "isNot", value: "4.5" })).toEqual({ OR: [{ NOT: { customFields: { path: ["hours"], equals: 4.5 } } }, blank("hours")] });
    expect(w({ field: "cf.urgent", operator: "is", value: "true" })).toEqual({ customFields: { path: ["urgent"], equals: true } });
    expect(w({ field: "cf.urgent", operator: "is", value: "false" })).toEqual({ OR: [{ NOT: { customFields: { path: ["urgent"], equals: true } } }, blank("urgent")] });
    // Phase 223: a number field compared and in a range (either way round); "not between" keeps the blank.
    expect(w({ field: "cf.hours", operator: "gt", value: "8" })).toEqual({ customFields: { path: ["hours"], gt: 8 } });
    expect(w({ field: "cf.hours", operator: "lte", value: "0.5" })).toEqual({ customFields: { path: ["hours"], lte: 0.5 } });
    const inside = { AND: [{ customFields: { path: ["hours"], gte: 2 } }, { customFields: { path: ["hours"], lte: 10 } }] };
    expect(w({ field: "cf.hours", operator: "between", value: ["10", "2"] })).toEqual(inside);
    expect(w({ field: "cf.hours", operator: "notBetween", value: ["2", "10"] })).toEqual({ OR: [{ NOT: inside }, blank("hours")] });
  });

  it("match a worked-out number to the cent, as a stored one is filtered (Phase 226)", () => {
    expect(numberMatches(560, "is", ["560"])).toBe(true);
    expect(numberMatches(560.1, "is", ["560.10"])).toBe(true);
    expect(numberMatches(0.1 + 0.2, "is", ["0.3"])).toBe(true);
    expect(numberMatches(560, "isNot", ["560"])).toBe(false);
    expect(numberMatches(560, "gt", ["559.99"])).toBe(true);
    expect(numberMatches(560, "lt", ["560"])).toBe(false);
    expect(numberMatches(560, "gte", ["560"])).toBe(true);
    expect(numberMatches(560, "lte", ["559"])).toBe(false);
    expect(numberMatches(560, "between", ["1000", "500"])).toBe(true);
    expect(numberMatches(560, "notBetween", ["500", "1000"])).toBe(false);
    expect(numberMatches(0, "notBetween", ["500", "1000"])).toBe(true);
    expect(numberMatches(560, "gt", ["lots"])).toBe(false);
    expect(numberMatches(560, "between", ["500"])).toBe(false);
    // Phase 227: a record without the number is empty; "is not" and "not between" keep it.
    expect(numberMatches(null, "isEmpty", [])).toBe(true);
    expect(numberMatches(4, "isEmpty", [])).toBe(false);
    expect(numberMatches(null, "isNotEmpty", [])).toBe(false);
    expect(numberMatches(0, "isNotEmpty", [])).toBe(true);
    expect(numberMatches(null, "gt", ["0"])).toBe(false);
    expect(numberMatches(null, "isNot", ["5"])).toBe(true);
    expect(numberMatches(null, "notBetween", ["1", "5"])).toBe(true);
    expect(numberMatches(null, "between", ["1", "5"])).toBe(false);
  });

  it("filter a worked-out column by the records worked out first, or none without them (Phase 226)", () => {
    const fields = { total: { kind: "worked" as const, label: "Total cost", worked: "purchase.total" } };
    const c: Condition = { field: "total", operator: "gt", value: "100" };
    expect(conditionWhere(c, fields, clock, {}, (x) => (x === c ? ["po1", "po2"] : undefined))).toEqual({ id: { in: ["po1", "po2"] } });
    expect(conditionWhere(c, fields, clock)).toEqual({ id: { in: [] } });
    expect(operatorsFor(fields.total)).not.toContain("isEmpty");
    expect(conditionProblem({ field: "total", operator: "gt", value: "lots" }, fields, {})).toMatch(/number/);
  });

  it("compare number columns, keeping records with no number for 'is not' and 'not between' (Phase 223)", () => {
    const fields = { cost: { kind: "number" as const, label: "Cost", column: "cost" }, hours: { kind: "number" as const, label: "Hours", column: "hours", nullable: false, integer: true } };
    const n = (c: Condition) => conditionWhere(c, fields, clock);
    expect(n({ field: "cost", operator: "is", value: "1500" })).toEqual({ cost: { equals: 1500 } });
    expect(n({ field: "cost", operator: "isNot", value: "1500" })).toEqual({ OR: [{ NOT: { cost: { equals: 1500 } } }, { cost: null }] });
    expect(n({ field: "cost", operator: "gte", value: "99.5" })).toEqual({ cost: { gte: 99.5 } });
    expect(n({ field: "cost", operator: "between", value: ["500", "100"] })).toEqual({ cost: { gte: 100, lte: 500 } });
    expect(n({ field: "cost", operator: "notBetween", value: ["100", "500"] })).toEqual({ OR: [{ OR: [{ cost: { lt: 100 } }, { cost: { gt: 500 } }] }, { cost: null }] });
    expect(n({ field: "cost", operator: "isEmpty" })).toEqual({ cost: null });
    // A column every record fills keeps no empty ones to add.
    expect(n({ field: "hours", operator: "isNot", value: "8" })).toEqual({ NOT: { hours: { equals: 8 } } });
    expect(operatorsFor(fields.hours)).not.toContain("isEmpty");
    expect(operatorsFor(fields.cost)).toEqual(["is", "isNot", "gt", "lt", "gte", "lte", "between", "notBetween", "isEmpty", "isNotEmpty"]);
    // Whole numbers only in a whole-number column; two numbers for a range.
    expect(conditionProblem({ field: "hours", operator: "gt", value: "7.5" }, fields, {})).toMatch(/whole number/);
    expect(conditionProblem({ field: "hours", operator: "gt", value: "7" }, fields, {})).toBeNull();
    expect(conditionProblem({ field: "cost", operator: "between", value: ["1", ""] }, fields, {})).toMatch(/both numbers/);
  });

  it("join conditions with AND or OR; no conditions filter nothing", () => {
    const a: Condition = { field: "title", operator: "contains", value: "a" };
    const b: Condition = { field: "priorityId", operator: "isEmpty" };
    expect(criteriaWhere({ match: "all", conditions: [a, b] }, CHANGE_CRITERIA, clock)).toEqual({ AND: [w(a), w(b)] });
    expect(criteriaWhere({ match: "any", conditions: [a, b] }, CHANGE_CRITERIA, clock)).toEqual({ OR: [w(a), w(b)] });
    expect(criteriaWhere({ match: "all", conditions: [] }, CHANGE_CRITERIA, clock)).toEqual({});
  });

  it("use the release list's own columns", () => {
    expect(conditionWhere({ field: "engineerId", operator: "is", value: ["u1"] }, RELEASE_CRITERIA, clock)).toEqual({ engineerId: { in: ["u1"] } });
    expect(conditionWhere({ field: "typeId", operator: "isEmpty" }, RELEASE_CRITERIA, clock)).toEqual({ typeId: null });
    expect(RELEASE_CRITERIA.approval).toBeUndefined();
  });
});

// Phase 264: date additional fields compared as days and periods.
describe("date additional fields in custom views", () => {
  const kinds: CustomKinds = { due: "date" };
  const problem = (operator: string, value?: string | string[]) => conditionProblem({ field: "cf.due", operator: operator as Condition["operator"], value }, CHANGE_CRITERIA, kinds);

  it("name their days in the desk's time zone, near midnight too", () => {
    // 23:30 on 31 December 2026 in Kolkata is still 2026 there, while it is 18:00 UTC.
    const late: Clock = { now: new Date("2026-12-31T18:00:00Z"), zone, firstWeekday: 1 };
    expect(daySpan("today", late)).toEqual({ from: "2026-12-31", to: "2027-01-01" });
    expect(daySpan("last_7_days", late)).toEqual({ from: "2026-12-25", to: "2027-01-01" });
    // 00:30 on 1 January in Kolkata is the new year, while UTC is still in 2026.
    const early: Clock = { now: new Date("2026-12-31T19:00:00Z"), zone, firstWeekday: 1 };
    expect(daySpan("today", early)).toEqual({ from: "2027-01-01", to: "2027-01-02" });
    expect(daySpan("2026-05-10", clock)).toEqual({ from: "2026-05-10", to: "2026-05-11" });
    expect(daySpan("2026-02-30", clock)).toBeNull();
  });

  it("take a date column's operators, and a day or a period", () => {
    expect(customOperators("date")).toEqual(["is", "isNot", "gt", "lt", "gte", "lte", "between", "notBetween", "isEmpty", "isNotEmpty"]);
    expect(problem("gt", "2026-05-10")).toBeNull();
    expect(problem("is", "this_month")).toBeNull();
    expect(problem("between", ["2026-05-10", "last_week"])).toBeNull();
    expect(problem("gt", "soon")).toBe("Pick a date or a period.");
    expect(problem("between", ["2026-05-10"])).toBe("Pick both dates.");
  });

  it("keep an old view's text conditions on them", () => {
    expect(problem("contains", "2026-05")).toBeNull();
    expect(problem("is", "soon")).toBeNull();
  });

  it("filter as days, keeping to the days' bounds", () => {
    const where = (operator: string, value: string | string[]) => JSON.stringify(conditionWhere({ field: "cf.due", operator: operator as Condition["operator"], value }, CHANGE_CRITERIA, clock, kinds));
    expect(where("is", "this_month")).toContain('"gte":"2026-11-01"');
    expect(where("is", "this_month")).toContain('"lt":"2026-12-01"');
    expect(where("gt", "2026-05-10")).toContain('"gte":"2026-05-11"');
    expect(where("gt", "2026-05-10")).toContain('"lte":"9999-12-31"');
    expect(where("lt", "2026-05-10")).toContain('"gte":"0000-01-01"');
    expect(where("contains", "2026-05")).toContain('"string_contains":"2026-05"');
  });
});