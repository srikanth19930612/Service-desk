import { describe, expect, it } from "vitest";
import { checkSchedule, occurrences, type WindowDef } from "./windows";

const base: WindowDef = {
  id: "w",
  name: "Weekend freeze",
  kind: "FREEZE",
  // Saturday 2026-10-17 00:00 in Kolkata.
  startsAt: new Date("2026-10-16T18:30:00Z"),
  durationMinutes: 48 * 60,
  recurrence: "WEEKLY",
  interval: 1,
  weekdays: [6],
  until: null,
  timeZone: "Asia/Kolkata",
  changeTypeIds: [],
  isActive: true,
};

const at = (iso: string) => new Date(iso);

describe("change windows", () => {
  it("repeats weekly on the chosen weekday and spans midnight", () => {
    const occ = occurrences(base, at("2026-10-20T00:00:00Z"), at("2026-11-02T00:00:00Z"));
    expect(occ.map((o) => o.start.toISOString())).toEqual(["2026-10-23T18:30:00.000Z", "2026-10-30T18:30:00.000Z"]);
    expect(occ[0].end.toISOString()).toBe("2026-10-25T18:30:00.000Z");
  });

  it("finds an occurrence that started before the range but still overlaps it", () => {
    // Sunday noon in Kolkata, inside the freeze that began Saturday 00:00.
    const occ = occurrences(base, at("2026-10-25T06:30:00Z"), at("2026-10-25T07:30:00Z"));
    expect(occ).toHaveLength(1);
    expect(occ[0].start.toISOString()).toBe("2026-10-23T18:30:00.000Z");
  });

  it("flags a change that straddles the start of a freeze", () => {
    const r = checkSchedule({ start: at("2026-10-23T17:00:00Z"), end: at("2026-10-23T19:00:00Z"), changeTypeId: null, isEmergency: false }, [base]);
    expect(r.freezes).toHaveLength(1);
    const clear = checkSchedule({ start: at("2026-10-23T16:00:00Z"), end: at("2026-10-23T18:30:00Z"), changeTypeId: null, isEmergency: false }, [base]);
    expect(clear.freezes).toHaveLength(0);
  });

  it("never flags emergency changes, and respects change-type filters", () => {
    const sched = { start: at("2026-10-24T06:00:00Z"), end: at("2026-10-24T08:00:00Z") };
    expect(checkSchedule({ ...sched, changeTypeId: null, isEmergency: true }, [base]).freezes).toHaveLength(0);
    const typed = { ...base, changeTypeIds: ["major"] };
    expect(checkSchedule({ ...sched, changeTypeId: "minor", isEmergency: false }, [typed]).freezes).toHaveLength(0);
    expect(checkSchedule({ ...sched, changeTypeId: "major", isEmergency: false }, [typed]).freezes).toHaveLength(1);
  });

  it("keeps wall-clock time across a daylight-saving change", () => {
    const london: WindowDef = {
      ...base,
      kind: "MAINTENANCE",
      timeZone: "Europe/London",
      // Sunday 2026-10-18 02:00 BST (01:00 UTC); clocks go back on 2026-10-25.
      startsAt: at("2026-10-18T01:00:00Z"),
      durationMinutes: 120,
      weekdays: [7],
    };
    const occ = occurrences(london, at("2026-10-17T00:00:00Z"), at("2026-11-02T00:00:00Z"));
    expect(occ.map((o) => o.start.toISOString())).toEqual(["2026-10-18T01:00:00.000Z", "2026-10-25T02:00:00.000Z", "2026-11-01T02:00:00.000Z"]);
  });

  it("requires the whole change inside a maintenance window when any apply", () => {
    const maint: WindowDef = { ...base, kind: "MAINTENANCE", durationMinutes: 240, weekdays: [3] }; // Wednesdays 00:00-04:00 IST
    const inside = checkSchedule({ start: at("2026-10-20T19:00:00Z"), end: at("2026-10-20T21:00:00Z"), changeTypeId: null, isEmergency: false }, [maint]);
    expect(inside.outsideMaintenance).toBe(false);
    const spills = checkSchedule({ start: at("2026-10-20T21:00:00Z"), end: at("2026-10-20T23:30:00Z"), changeTypeId: null, isEmergency: false }, [maint]);
    expect(spills.outsideMaintenance).toBe(true);
    expect(checkSchedule({ start: at("2026-10-20T21:00:00Z"), end: at("2026-10-20T23:30:00Z"), changeTypeId: null, isEmergency: false }, []).outsideMaintenance).toBe(false);
  });

  it("handles one-off, daily-interval, monthly and ended windows", () => {
    const once = { ...base, recurrence: "NONE" as const };
    expect(occurrences(once, at("2026-10-17T00:00:00Z"), at("2026-10-18T00:00:00Z"))).toHaveLength(1);
    expect(occurrences(once, at("2026-10-24T00:00:00Z"), at("2026-10-25T00:00:00Z"))).toHaveLength(0);
    const everyOther = { ...base, recurrence: "DAILY" as const, interval: 2, durationMinutes: 60 };
    expect(occurrences(everyOther, at("2026-10-16T00:00:00Z"), at("2026-10-23T00:00:00Z")).map((o) => o.start.toISOString())).toEqual([
      "2026-10-16T18:30:00.000Z",
      "2026-10-18T18:30:00.000Z",
      "2026-10-20T18:30:00.000Z",
      "2026-10-22T18:30:00.000Z",
    ]);
    const monthly = { ...base, recurrence: "MONTHLY" as const, durationMinutes: 60 };
    expect(occurrences(monthly, at("2026-10-01T00:00:00Z"), at("2027-01-01T00:00:00Z"))).toHaveLength(3);
    const ended = { ...base, until: at("2026-10-20T00:00:00Z") };
    expect(occurrences(ended, at("2026-10-20T00:00:00Z"), at("2026-12-01T00:00:00Z"))).toHaveLength(0);
  });
});

describe("yearly recurrence (Phase 154)", () => {
  const yearly = (startsAt: string, interval = 1): WindowDef => ({ ...base, recurrence: "YEARLY", interval, weekdays: [], startsAt: new Date(startsAt), durationMinutes: 1, timeZone: "UTC" });

  it("comes round on the same date each year at the same time", () => {
    const occ = occurrences(yearly("2026-03-15T09:30:00Z"), at("2026-01-01T00:00:00Z"), at("2029-12-31T00:00:00Z"));
    expect(occ.map((o) => o.start.toISOString())).toEqual(["2026-03-15T09:30:00.000Z", "2027-03-15T09:30:00.000Z", "2028-03-15T09:30:00.000Z", "2029-03-15T09:30:00.000Z"]);
  });

  it("skips years by the interval", () => {
    const occ = occurrences(yearly("2026-03-15T09:30:00Z", 2), at("2026-01-01T00:00:00Z"), at("2031-12-31T00:00:00Z"));
    expect(occ.map((o) => o.start.toISOString().slice(0, 10))).toEqual(["2026-03-15", "2028-03-15", "2030-03-15"]);
  });

  it("brings 29 February round in leap years only", () => {
    const occ = occurrences(yearly("2028-02-29T08:00:00Z"), at("2028-01-01T00:00:00Z"), at("2033-01-01T00:00:00Z"));
    expect(occ.map((o) => o.start.toISOString().slice(0, 10))).toEqual(["2028-02-29", "2032-02-29"]);
  });
});
