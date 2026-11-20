// Phase 264: the calendar-day check the date field and both condition languages share.
import { describe, expect, it } from "vitest";
import { isCalendarDay } from "./calendar-day";
import { parseCriteria } from "./requests/criteria";
import { applyCustomValues } from "./requests/custom-fields";

describe("isCalendarDay", () => {
  it("takes real days written yyyy-mm-dd", () => {
    expect(isCalendarDay("2026-05-10")).toBe(true);
    expect(isCalendarDay("2024-02-29")).toBe(true);
  });

  it("refuses days that do not exist without throwing, and other forms", () => {
    for (const v of ["2026-13-01", "2026-00-10", "2026-05-32", "2026-02-30", "2026-02-29", "2026-5-10", "10/05/2026", "", null, 20260510]) {
      expect(() => isCalendarDay(v)).not.toThrow();
      expect(isCalendarDay(v)).toBe(false);
    }
  });

  it("keeps a condition naming an impossible day out, and a date field from saving one", () => {
    expect(parseCriteria({ match: "all", conditions: [{ field: "cf.due", operator: "gt", value: "2026-13-01" }] })).toBeNull();
    const defs = [{ key: "due", label: "Due", type: "DATE" as const, options: null, required: false, showInPortal: true, isActive: true }];
    expect(applyCustomValues(defs, { due: "2026-13-01" }, { audience: "console" }).errors).toEqual({ "cf.due": ["Pick a date."] });
    expect(applyCustomValues(defs, { due: "2026-05-10" }, { audience: "console" }).values).toEqual({ due: "2026-05-10" });
  });
});
