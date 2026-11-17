import { describe, expect, it } from "vitest";
import { customFieldsIn, evaluateCriteria, parseCriteria, type Criteria } from "./criteria";

const subject = {
  subject: "Printer on 3rd floor jammed",
  categoryId: "cat_hw",
  priorityId: "p_high",
  groupId: null,
  kind: "INCIDENT",
};

describe("evaluateCriteria", () => {
  it("matches everything when there are no conditions", () => {
    expect(evaluateCriteria({ match: "all", conditions: [] }, subject)).toBe(true);
    expect(evaluateCriteria(null, subject)).toBe(true);
  });

  it("ANDs conditions for match=all", () => {
    const c: Criteria = {
      match: "all",
      conditions: [
        { field: "categoryId", operator: "is", value: "cat_hw" },
        { field: "subject", operator: "contains", value: "PRINTER" },
      ],
    };
    expect(evaluateCriteria(c, subject)).toBe(true);
    expect(evaluateCriteria(c, { ...subject, categoryId: "cat_net" })).toBe(false);
  });

  it("ORs conditions for match=any", () => {
    const c: Criteria = {
      match: "any",
      conditions: [
        { field: "priorityId", operator: "is", value: "p_low" },
        { field: "subject", operator: "startsWith", value: "printer" },
      ],
    };
    expect(evaluateCriteria(c, subject)).toBe(true);
  });

  it("supports is with several values and empty checks", () => {
    const c: Criteria = {
      match: "all",
      conditions: [
        { field: "priorityId", operator: "is", value: ["p_high", "p_crit"] },
        { field: "groupId", operator: "isEmpty" },
      ],
    };
    expect(evaluateCriteria(c, subject)).toBe(true);
    expect(evaluateCriteria(c, { ...subject, groupId: "g1" })).toBe(false);
  });

  it("handles negative operators", () => {
    expect(
      evaluateCriteria({ match: "all", conditions: [{ field: "subject", operator: "notContains", value: "vpn" }] }, subject),
    ).toBe(true);
    expect(
      evaluateCriteria({ match: "all", conditions: [{ field: "categoryId", operator: "isNot", value: "cat_hw" }] }, subject),
    ).toBe(false);
  });
});

describe("parseCriteria", () => {
  it("returns null for malformed JSON instead of throwing", () => {
    expect(parseCriteria({ match: "all", conditions: [{ field: "nope", operator: "is", value: "x" }] })).toBeNull();
    expect(parseCriteria("garbage")).toBeNull();
  });

  it("rejects operators that do not fit the field type", () => {
    expect(parseCriteria({ conditions: [{ field: "categoryId", operator: "contains", value: "x" }] })).toBeNull();
  });

  it("requires a value except for empty checks", () => {
    expect(parseCriteria({ conditions: [{ field: "subject", operator: "contains" }] })).toBeNull();
    expect(parseCriteria({ conditions: [{ field: "groupId", operator: "isEmpty" }] })).not.toBeNull();
  });
});

describe("conditions on additional fields", () => {
  const cond = (field: string, operator: string, value?: string | string[]) => parseCriteria({ match: "all", conditions: [{ field, operator, value }] });

  it("accepts cf.<key> fields with any operator and refuses malformed keys", () => {
    expect(cond("cf.asset_tag", "startsWith", "AST")).not.toBeNull();
    expect(cond("cf.os", "is", ["win"])).not.toBeNull();
    expect(cond("cf.Asset", "is", "x")).toBeNull();
    expect(cond("cf.", "is", "x")).toBeNull();
    expect(cond("cfx.asset", "is", "x")).toBeNull();
  });

  it("tests single values like text and lists entry by entry", () => {
    const subject = { "cf.os": "win", "cf.apps": ["office", "vpn"], "cf.vip": "true" };
    expect(evaluateCriteria(cond("cf.os", "is", ["win", "mac"]), subject)).toBe(true);
    expect(evaluateCriteria(cond("cf.apps", "is", ["vpn"]), subject)).toBe(true);
    expect(evaluateCriteria(cond("cf.apps", "isNot", ["vpn"]), subject)).toBe(false);
    expect(evaluateCriteria(cond("cf.apps", "isNot", ["crm"]), subject)).toBe(true);
    expect(evaluateCriteria(cond("cf.apps", "contains", "off"), subject)).toBe(true);
    expect(evaluateCriteria(cond("cf.vip", "is", ["true"]), subject)).toBe(true);
    expect(evaluateCriteria(cond("cf.apps", "isEmpty"), { "cf.apps": [] })).toBe(true);
  });

  it("treats unknown or unset fields as empty instead of failing", () => {
    expect(evaluateCriteria(cond("cf.gone", "isEmpty"), {})).toBe(true);
    expect(evaluateCriteria(cond("cf.gone", "is", ["x"]), {})).toBe(false);
  });

  it("compares number fields as numbers (Phase 224)", () => {
    const subject = { "cf.seats": "12", "cf.cost": "1500.5", "cf.note": "lots", "cf.apps": ["office"] };
    expect(evaluateCriteria(cond("cf.seats", "gt", "9"), subject)).toBe(true);
    // As numbers, not text: "12" is not less than "9".
    expect(evaluateCriteria(cond("cf.seats", "lt", "9"), subject)).toBe(false);
    expect(evaluateCriteria(cond("cf.seats", "gte", "12"), subject)).toBe(true);
    expect(evaluateCriteria(cond("cf.cost", "lte", "1500.49"), subject)).toBe(false);
    expect(evaluateCriteria(cond("cf.seats", "between", ["20", "10"]), subject)).toBe(true);
    expect(evaluateCriteria(cond("cf.seats", "notBetween", ["10", "20"]), subject)).toBe(false);
    // A value that is not a number is never greater or between; "not between" keeps it, and an empty one.
    expect(evaluateCriteria(cond("cf.note", "gt", "0"), subject)).toBe(false);
    expect(evaluateCriteria(cond("cf.apps", "between", ["0", "9"]), subject)).toBe(false);
    expect(evaluateCriteria(cond("cf.note", "notBetween", ["0", "9"]), subject)).toBe(true);
    expect(evaluateCriteria(cond("cf.gone", "notBetween", ["0", "9"]), subject)).toBe(true);
    expect(evaluateCriteria(cond("cf.gone", "lt", "9"), subject)).toBe(false);
  });

  it("takes a comparison on additional fields only, with a number or two for a range (Phase 224)", () => {
    expect(cond("cf.seats", "gt", "4")).not.toBeNull();
    expect(cond("cf.seats", "between", ["4", "-2.5"])).not.toBeNull();
    expect(cond("cf.seats", "gt", "four")).toBeNull();
    expect(cond("cf.seats", "gt", " ")).toBeNull();
    expect(cond("cf.seats", "between", ["4"])).toBeNull();
    expect(cond("cf.seats", "between", ["4", ""])).toBeNull();
    expect(cond("cf.seats", "lt", ["4", "5"])).toBeNull();
    expect(cond("subject", "gt", "4")).toBeNull();
    expect(cond("priorityId", "between", ["1", "2"])).toBeNull();
  });

  it("lists the additional fields a criteria object names", () => {
    expect(customFieldsIn(parseCriteria({ match: "any", conditions: [
      { field: "cf.os", operator: "is", value: ["win"] },
      { field: "priorityId", operator: "is", value: ["p1"] },
      { field: "cf.os", operator: "isEmpty" },
      { field: "cf.apps", operator: "isEmpty" },
    ] }))).toEqual(["os", "apps"]);
  });
});
