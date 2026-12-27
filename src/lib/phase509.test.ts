// Phase 509: September is "Sep" in every date of the desk.
import { describe, expect, it } from "vitest";
import { dayText } from "./history-values";
import { formatDate, formatDateTime } from "./time";

describe("a date in the standard format", () => {
  it("has the month in three letters, September too", () => {
    const at = new Date("2027-09-30T06:30:00Z");
    expect(formatDate(at, "Asia/Kolkata", "default")).toBe("30 Sep 2027");
    expect(formatDateTime(at, "Asia/Kolkata", "default")).toMatch(/^30 Sep 2027, 12:00\s?pm$/i);
    expect(dayText(new Date("2027-09-01T00:00:00Z"))).toBe("1 Sep 2027");
    for (let m = 0; m < 12; m++) expect(formatDate(new Date(Date.UTC(2027, m, 15)), "UTC", "default")).toMatch(/^15 [A-Z][a-z]{2} 2027$/);
  });
});