import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { generatedRange, MAINTENANCE_STATES, maintenanceRef, maintenanceState, monthDays, prefixesOf, stateWhere, type MaintenanceState } from "./list";

describe("maintenance IDs", () => {
  it("numbers each kind with the reference's prefix", () => {
    expect([maintenanceRef({ kind: "REQUEST", number: 2 }), maintenanceRef({ kind: "CHANGE", number: 1 }), maintenanceRef({ kind: "TASK", number: 1 })]).toEqual(["RQM-2", "CHM-1", "TKM-1"]);
  });

  it("uses the prefixes set in Maintenance settings (Phase 255)", () => {
    const prefixes = prefixesOf({ requestPrefix: "PM-", changePrefix: "", taskPrefix: "JOB/" });
    expect([maintenanceRef({ kind: "REQUEST", number: 7 }, prefixes), maintenanceRef({ kind: "CHANGE", number: 3 }, prefixes), maintenanceRef({ kind: "TASK", number: 12 }, prefixes)]).toEqual(["PM-7", "3", "JOB/12"]);
  });
});

describe("maintenance states", () => {
  const next = new Date("2026-11-16T05:50:00Z");
  const cases: [Parameters<typeof maintenanceState>[0], MaintenanceState][] = [
    [{ isActive: true, nextRunAt: next, lastRunFailed: false }, "active"],
    [{ isActive: true, nextRunAt: null, lastRunFailed: false }, "completed"],
    [{ isActive: true, nextRunAt: next, lastRunFailed: true }, "failed"],
    [{ isActive: true, nextRunAt: null, lastRunFailed: true }, "failed"],
    [{ isActive: false, nextRunAt: next, lastRunFailed: true }, "suspended"],
    [{ isActive: false, nextRunAt: null, lastRunFailed: false }, "suspended"],
  ];

  /** Whether a schedule meets a filter, read the way the database would. */
  const meets = (s: Parameters<typeof maintenanceState>[0], where: ReturnType<typeof stateWhere>) =>
    Object.entries(where).every(([k, v]) => {
      const value = s[k as keyof typeof s];
      if (v && typeof v === "object" && "not" in v) return value !== (v as { not: unknown }).not;
      return value === v;
    });

  it("puts each schedule in exactly one state, the filter agreeing with the badge", () => {
    for (const [s, want] of cases) {
      expect(maintenanceState(s)).toBe(want);
      const matched = (Object.keys(MAINTENANCE_STATES) as MaintenanceState[]).filter((st) => meets(s, stateWhere(st)));
      expect(matched).toEqual([want]);
    }
  });
});

describe("the record's month", () => {
  const zone = "Asia/Kolkata";
  const now = DateTime.fromISO("2026-11-03T20:20", { zone });

  it("lays out whole weeks from the first weekday and marks runs on the viewer's day", () => {
    const month = DateTime.fromISO("2026-11-01", { zone });
    // Raised on 16 October; one run on 16 November at 11:20; one at 23:50 UTC on 29 November,
    // which is already 30 November in Kolkata.
    const days = monthDays(month, 7, now, [new Date("2026-10-16T05:50:00Z")], [new Date("2026-11-16T05:50:00Z"), new Date("2026-11-29T23:50:00Z")]);
    expect([days[0].date, days.at(-1)!.date, days.length]).toEqual(["2026-11-01", "2026-12-05", 35]);
    expect(days.filter((d) => d.scheduled).map((d) => d.date)).toEqual(["2026-11-16", "2026-11-30"]);
    expect(days.find((d) => d.today)?.date).toBe("2026-11-03");
    expect(days.filter((d) => d.weekend && d.inMonth).length).toBe(9);
    // October's run is outside this grid; it shows on October's.
    const october = monthDays(DateTime.fromISO("2026-10-01", { zone }), 7, now, [new Date("2026-10-16T05:50:00Z")], []);
    expect(october.filter((d) => d.generated).map((d) => d.date)).toEqual(["2026-10-16"]);
    // Weeks from Monday start the grid on 26 October.
    expect(monthDays(month, 1, now, [], [])[0].date).toBe("2026-10-26");
  });
});

describe("the Generated tab's periods", () => {
  it("spans the reference's choices", () => {
    const now = DateTime.fromISO("2026-11-03T20:20", { zone: "Asia/Kolkata" });
    const span = (p: Parameters<typeof generatedRange>[0]) => {
      const r = generatedRange(p, now)!;
      return `${DateTime.fromJSDate(r.from, { zone: "Asia/Kolkata" }).toISODate()} – ${DateTime.fromJSDate(new Date(r.to.getTime() - 1), { zone: "Asia/Kolkata" }).toISODate()}`;
    };
    expect(generatedRange("all", now)).toBeNull();
    expect([span("today"), span("last7"), span("last30"), span("this_month"), span("last_month")]).toEqual([
      "2026-11-03 – 2026-11-03",
      "2026-10-28 – 2026-11-03",
      "2026-10-05 – 2026-11-03",
      "2026-11-01 – 2026-11-30",
      "2026-10-01 – 2026-10-31",
    ]);
  });
});

describe("custom generated period (Phase 154)", () => {
  const now = DateTime.fromISO("2026-11-03T15:00:00", { zone: "Asia/Kolkata" });
  const iso = (d: Date) => DateTime.fromJSDate(d, { zone: "Asia/Kolkata" }).toISO();

  it("runs from the start of the first day to the end of the last, in the viewer zone", () => {
    const r = generatedRange("custom", now, { from: "2026-10-05", to: "2026-10-07" })!;
    expect([iso(r.from), iso(r.to)]).toEqual(["2026-10-05T00:00:00.000+05:30", "2026-10-08T00:00:00.000+05:30"]);
  });

  it("swaps days given the wrong way round", () => {
    const r = generatedRange("custom", now, { from: "2026-10-07", to: "2026-10-05" })!;
    expect([iso(r.from), iso(r.to)]).toEqual(["2026-10-05T00:00:00.000+05:30", "2026-10-08T00:00:00.000+05:30"]);
  });

  it("leaves an empty side open, and shows all with neither day or with nonsense", () => {
    const after = generatedRange("custom", now, { from: "2026-10-05" })!;
    expect(iso(after.from)).toBe("2026-10-05T00:00:00.000+05:30");
    expect(after.to.getUTCFullYear()).toBeGreaterThan(9000);
    const before = generatedRange("custom", now, { to: "2026-10-05" })!;
    expect(before.from.getTime()).toBe(0);
    expect(iso(before.to)).toBe("2026-10-06T00:00:00.000+05:30");
    expect(generatedRange("custom", now, {})).toBeNull();
    expect(generatedRange("custom", now, { from: "5 Oct", to: "2026-13-40" })).toBeNull();
  });
});
