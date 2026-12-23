import { describe, expect, it } from "vitest";
import { inForce, isoDay, planVisits, serviceContractState, visitCount, visitState } from "./terms";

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