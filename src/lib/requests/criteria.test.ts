import { describe, expect, it } from "vitest";
import { evaluateCriteria, parseCriteria, type Criteria } from "./criteria";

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
