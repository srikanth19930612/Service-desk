// Phase 276: a history value is read as a date only when it is a whole, valid date and time.
import { describe, expect, it } from "vitest";
import { historyDate } from "./history-values";

describe("historyDate", () => {
  it("reads the dates the history writes", () => {
    expect(historyDate("2031-01-01T10:30:00.000Z")?.toISOString()).toBe("2031-01-01T10:30:00.000Z");
    expect(historyDate("2031-01-01T10:30:00Z")?.toISOString()).toBe("2031-01-01T10:30:00.000Z");
    expect(historyDate("2031-01-01T10:30")).not.toBeNull();
  });

  it("leaves text that only begins like a date, invalid dates and empty values alone", () => {
    expect(historyDate("2026-11-20T10:00 call with vendor")).toBeNull();
    expect(historyDate("2026-12-01T&M hours")).toBeNull();
    expect(historyDate("2026-13-45T99:99:00Z")).toBeNull();
    expect(historyDate("Printer on floor 3")).toBeNull();
    expect(historyDate(null)).toBeNull();
    expect(historyDate("")).toBeNull();
  });
});
