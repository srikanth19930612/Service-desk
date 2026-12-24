import { describe, expect, it } from "vitest";
import { cycleDates, daysBeforeEnd, inForce, isoDay, minutesText, planVisits, serviceContractState, supportClock, visitCount, visitState, withTax } from "./terms";

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const term = { startDate: day("2027-04-01"), endDate: day("2028-03-31"), canceledAt: null, notifyDaysBefore: 60 };

describe("a service contract's status", () => {
  it("follows its dates", () => {
    expect(serviceContractState(term, day("2027-03-31"))).toBe("UPCOMING");
    expect(serviceContractState(term, day("2027-04-01"))).toBe("ACTIVE");
    expect(serviceContractState(term, day("2028-01-30"))).toBe("ACTIVE");
    expect(serviceContractState(term, day("2028-02-01"))).toBe("EXPIRING");
    // Its last day still counts.
    expect(serviceContractState(term, new Date("2028-03-31T23:00:00Z"))).toBe("EXPIRING");
    expect(serviceContractState(term, day("2028-04-01"))).toBe("EXPIRED");
    expect(serviceContractState({ ...term, canceledAt: day("2027-06-01") }, day("2027-07-01"))).toBe("CANCELED");
  });
});

describe("whether a contract covers a moment", () => {
  it("covers its first and last day in any time zone, and nothing well outside", () => {
    // 02:00 in India on the first day is still the day before in UTC.
    expect(inForce(term, new Date("2027-03-31T20:30:00Z"))).toBe(true);
    expect(inForce(term, new Date("2027-03-31T08:00:00Z"))).toBe(false);
    // Late on the last day on the west coast of America is the next day in UTC.
    expect(inForce(term, new Date("2028-04-01T06:00:00Z"))).toBe(true);
    expect(inForce(term, new Date("2028-04-01T13:00:00Z"))).toBe(false);
  });
  it("stops covering from the moment it is cancelled", () => {
    const cancelled = { ...term, canceledAt: day("2027-09-01") };
    expect(inForce(cancelled, day("2027-08-31"))).toBe(true);
    expect(inForce(cancelled, day("2027-09-02"))).toBe(false);
  });
});

describe("planned visits", () => {
  it("are spread evenly over the term", () => {
    expect(planVisits(term.startDate, term.endDate, 4).map(isoDay)).toEqual(["2027-05-16", "2027-08-16", "2027-11-15", "2028-02-15"]);
    expect(planVisits(term.startDate, term.endDate, 0)).toEqual([]);
  });
  it("follow the length of the term", () => {
    expect(visitCount(day("2027-04-01"), day("2029-03-31"), 4)).toBe(8);
    expect(visitCount(day("2027-04-01"), day("2027-09-30"), 4)).toBe(2);
    // A short term still gets the one visit it was promised.
    expect(visitCount(day("2027-04-01"), day("2027-04-30"), 2)).toBe(1);
    expect(visitCount(day("2027-04-30"), day("2027-04-01"), 2)).toBe(0);
  });
  it("are due in their last week and missed once their day has gone", () => {
    const v = { plannedFor: day("2027-05-16"), doneOn: null };
    expect(visitState(v, day("2027-05-01"))).toBe("PLANNED");
    expect(visitState(v, day("2027-05-10"))).toBe("DUE");
    expect(visitState(v, new Date("2027-05-16T20:00:00Z"))).toBe("DUE");
    expect(visitState(v, day("2027-05-18"))).toBe("MISSED");
    expect(visitState({ ...v, doneOn: day("2027-05-20") }, day("2027-06-01"))).toBe("DONE");
  });
});

// Phase 429: what the six-step form works out.
describe("the visit cycles of a contract", () => {
  const days = (first: string, end: string, months: number) => cycleDates(day(first), day(end), months).map(isoDay);
  it("are the first planned visit and the same day every so many months, up to the last day of the term", () => {
    expect(days("2027-04-10", "2028-03-31", 3)).toEqual(["2027-04-10", "2027-07-10", "2027-10-10", "2028-01-10"]);
    expect(days("2027-04-01", "2028-03-31", 6)).toEqual(["2027-04-01", "2027-10-01"]);
    expect(days("2027-04-01", "2028-04-01", 12)).toEqual(["2027-04-01", "2028-04-01"]);
    expect(days("2027-04-10", "2028-03-31", 1)).toHaveLength(12);
  });
  it("take the last day of a month too short for the day, without drifting", () => {
    expect(days("2027-10-31", "2028-03-31", 1)).toEqual(["2027-10-31", "2027-11-30", "2027-12-31", "2028-01-31", "2028-02-29", "2028-03-31"]);
  });
  it("are none when the first visit is after the term, or the cycle makes no sense", () => {
    expect(days("2028-04-01", "2028-03-31", 3)).toEqual([]);
    expect(days("2027-04-10", "2028-03-31", 0)).toEqual([]);
  });
});

describe("the sums of a contract", () => {
  it("add the tax to the value, to the paisa", () => {
    expect(withTax(480000, 18)).toEqual({ tax: 86400, total: 566400 });
    expect(withTax(1234.56, 18)).toEqual({ tax: 222.22, total: 1456.78 });
    expect(withTax(1000, null)).toEqual({ tax: 0, total: 1000 });
    expect(withTax(null, 18)).toBeNull();
  });
  it("count the reminder day and the notice deadline back from the last day", () => {
    expect(isoDay(daysBeforeEnd(day("2028-03-31"), 90))).toBe("2028-01-01");
    expect(isoDay(daysBeforeEnd(day("2028-03-31"), 30))).toBe("2028-03-01");
    expect(isoDay(daysBeforeEnd(day("2028-03-31"), 0))).toBe("2028-03-31");
  });
  it("say a target's minutes in words", () => {
    expect([15, 90, 240, 1440, 2880, 1500].map(minutesText)).toEqual(["15 min", "1 h 30 min", "4 h", "1 d", "2 d", "1 d 1 h"]);
    expect([null, 0].map(minutesText)).toEqual(["—", "—"]);
  });
});

describe("the clock of a contract's SLAs", () => {
  it("follows its support hours", () => {
    expect(supportClock("24X7")).toEqual({ ignoreOperationalHours: true, includeHolidays: true, includeWeekends: true });
    expect(supportClock("24X5")).toEqual({ ignoreOperationalHours: true, includeHolidays: false, includeWeekends: false });
    // The site's working hours, also when nothing is chosen.
    expect(supportClock("BUSINESS")).toEqual(supportClock(null));
    expect(supportClock(null).ignoreOperationalHours).toBe(false);
  });
});