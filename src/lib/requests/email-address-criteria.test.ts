// The To and Cc conditions: the addresses an emailed request was sent to and copied to.
import { describe, expect, it } from "vitest";
import { ConditionSchema, evaluateCriteria, type Criteria } from "./criteria";
import { conditionWhere } from "./criteria-where";

const subject = { subject: "Printer", to: ["helpdesk@example.com", "sales-help@example.com"], cc: [] };
const one = (field: "to" | "cc", operator: "is" | "isNot" | "isEmpty" | "isNotEmpty", value?: string): Criteria => ({ match: "all", conditions: [{ field, operator, value }] });

describe("To and Cc conditions", () => {
  it("match one of the addresses, whatever the case", () => {
    expect(evaluateCriteria(one("to", "is", "Sales-Help@Example.com"), subject)).toBe(true);
    expect(evaluateCriteria(one("to", "is", "hr@example.com"), subject)).toBe(false);
    expect(evaluateCriteria(one("to", "isNot", "hr@example.com"), subject)).toBe(true);
    expect(evaluateCriteria(one("cc", "isEmpty"), subject)).toBe(true);
    expect(evaluateCriteria(one("to", "isNotEmpty"), subject)).toBe(true);
    // A request not raised by email has no addresses.
    expect(evaluateCriteria(one("to", "is", "helpdesk@example.com"), { subject: "Typed in" })).toBe(false);
  });

  it("take only the list operators", () => {
    expect(ConditionSchema.safeParse({ field: "to", operator: "contains", value: "example" }).success).toBe(false);
    expect(ConditionSchema.safeParse({ field: "cc", operator: "is", value: "a@example.com" }).success).toBe(true);
  });

  it("filter the stored lists in the database", () => {
    expect(conditionWhere({ field: "to", operator: "is", value: "Sales-Help@Example.com " })).toEqual({ emailTo: { hasSome: ["sales-help@example.com"] } });
    expect(conditionWhere({ field: "cc", operator: "isNot", value: ["a@x.io", "B@x.io"] })).toEqual({ NOT: { emailCc: { hasSome: ["a@x.io", "b@x.io"] } } });
    expect(conditionWhere({ field: "cc", operator: "isEmpty" })).toEqual({ emailCc: { isEmpty: true } });
  });
});
