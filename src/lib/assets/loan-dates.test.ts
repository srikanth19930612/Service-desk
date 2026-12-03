// Phase 335: a loan's due day is the end of the day picked, in the zone of the person picking it.
import { describe, expect, it } from "vitest";
import { dayIn, daysAfter, loanDueAt } from "./loan-dates";

describe("loanDueAt", () => {
  it("is 23:59 of the day in the picker's zone, whatever zone the server runs in", () => {
    expect(loanDueAt("2031-01-14", "Asia/Kolkata")?.toISOString()).toBe("2031-01-14T18:29:00.000Z");
    expect(loanDueAt("2031-01-14", "Pacific/Auckland")?.toISOString()).toBe("2031-01-14T10:59:00.000Z");
    expect(loanDueAt("2031-01-14", "America/New_York")?.toISOString()).toBe("2031-01-15T04:59:00.000Z");
    expect(loanDueAt("2031-01-14", "UTC")?.toISOString()).toBe("2031-01-14T23:59:00.000Z");
  });

  it("reads back as the same day in that zone", () => {
    for (const zone of ["Asia/Kolkata", "Pacific/Auckland", "America/New_York", "UTC"]) expect(dayIn(loanDueAt("2031-01-14", zone)!, zone)).toBe("2031-01-14");
  });

  it("is none for what is no day", () => {
    expect(loanDueAt("", "UTC")).toBeNull();
    expect(loanDueAt("14/01/2031", "UTC")).toBeNull();
    expect(loanDueAt("2031-02-30", "UTC")).toBeNull();
    expect(loanDueAt("2031-01-14T10:00", "UTC")).toBeNull();
  });
});

describe("dayIn and daysAfter", () => {
  it("give a moment's day in a zone, and days later by the calendar", () => {
    const at = new Date("2031-01-14T20:00:00Z");
    expect(dayIn(at, "UTC")).toBe("2031-01-14");
    expect(dayIn(at, "Asia/Kolkata")).toBe("2031-01-15");
    expect(dayIn(at, "America/New_York")).toBe("2031-01-14");
    expect(daysAfter("2031-01-30", 14)).toBe("2031-02-13");
    expect(daysAfter("2031-03-08", 1)).toBe("2031-03-09");
    expect(daysAfter("2031-12-31", 1)).toBe("2032-01-01");
  });
});
