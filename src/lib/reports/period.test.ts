import { describe, expect, it } from "vitest";
import { monthRange, namedMonth } from "./period";

describe("calendar months for reports", () => {
  const now = new Date("2027-03-05T10:00:00Z");
  it("are whole months in the desk's time zone", () => {
    const last = monthRange("lastMonth", "Asia/Kolkata", now);
    // February 2027 in India starts at 18:30 UTC the evening before.
    expect(last.since.toISOString()).toBe("2027-01-31T18:30:00.000Z");
    expect(last.until.toISOString()).toBe("2027-02-28T18:30:00.000Z");
    expect(last.label).toBe("February 2027");
    const current = monthRange("thisMonth", "UTC", now);
    expect([current.since.toISOString(), current.until.toISOString(), current.label]).toEqual(["2027-03-01T00:00:00.000Z", "2027-04-01T00:00:00.000Z", "March 2027"]);
    // Just after midnight in India on the 1st is still the last day of the month before in UTC.
    expect(monthRange("thisMonth", "Asia/Kolkata", new Date("2027-02-28T19:00:00Z")).label).toBe("March 2027");
  });
  it("read a month named as 2027-03, and nothing else", () => {
    expect(namedMonth("2026-12", "UTC")).toMatchObject({ key: "2026-12", label: "December 2026" });
    expect(namedMonth("2026-12", "UTC")!.until.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    for (const bad of [null, "", "2026-13", "2026-1", "last", "2026-12-01"]) expect(namedMonth(bad, "UTC")).toBeNull();
  });
});