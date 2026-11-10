import { describe, expect, it } from "vitest";
import { addBusinessMinutes, businessMinutesBetween, isWithinBusinessHours, type BusinessCalendar } from "./business-hours";

// Monday-Friday 09:00-18:00
const weekdays = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  isWorkingDay: weekday >= 1 && weekday <= 5,
  startMinute: 9 * 60,
  endMinute: 18 * 60,
}));

const ist: BusinessCalendar = { timeZone: "Asia/Kolkata", is24x7: false, days: weekdays, holidays: [] };
const iso = (s: string) => new Date(s);

describe("addBusinessMinutes", () => {
  it("adds within the same working day", () => {
    // Wed 2026-10-14 10:00 IST = 04:30Z
    expect(addBusinessMinutes(iso("2026-10-14T04:30:00Z"), 60, ist).toISOString()).toBe("2026-10-14T05:30:00.000Z");
  });

  it("starts the clock at opening time when created before hours", () => {
    // Wed 07:00 IST -> clock starts 09:00 IST (03:30Z); +30m = 04:00Z
    expect(addBusinessMinutes(iso("2026-10-14T01:30:00Z"), 30, ist).toISOString()).toBe("2026-10-14T04:00:00.000Z");
  });

  it("rolls over the end of day", () => {
    // Wed 17:00 IST (11:30Z) + 2h -> 1h today, 1h Thu from 09:00 -> Thu 10:00 IST (04:30Z)
    expect(addBusinessMinutes(iso("2026-10-14T11:30:00Z"), 120, ist).toISOString()).toBe("2026-10-15T04:30:00.000Z");
  });

  it("skips weekends", () => {
    // Fri 2026-10-16 17:00 IST + 2h -> Mon 2026-10-19 10:00 IST
    expect(addBusinessMinutes(iso("2026-10-16T11:30:00Z"), 120, ist).toISOString()).toBe("2026-10-19T04:30:00.000Z");
  });

  it("skips one-off and recurring holidays unless told to include them", () => {
    const cal: BusinessCalendar = {
      ...ist,
      holidays: [
        { date: "2026-10-19", recurring: false },
        { date: "2020-10-20", recurring: true },
      ],
    };
    // Fri 17:00 + 2h -> Mon and Tue are holidays -> Wed 2026-10-21 10:00 IST
    expect(addBusinessMinutes(iso("2026-10-16T11:30:00Z"), 120, cal).toISOString()).toBe("2026-10-21T04:30:00.000Z");
    expect(addBusinessMinutes(iso("2026-10-16T11:30:00Z"), 120, cal, { includeHolidays: true }).toISOString()).toBe(
      "2026-10-19T04:30:00.000Z",
    );
  });

  it("ignores operational hours when asked", () => {
    expect(addBusinessMinutes(iso("2026-10-16T11:30:00Z"), 120, ist, { ignoreOperationalHours: true }).toISOString()).toBe(
      "2026-10-16T13:30:00.000Z",
    );
  });

  it("uses the site's own time zone", () => {
    const ny: BusinessCalendar = { ...ist, timeZone: "America/New_York" };
    // Wed 2026-10-14 17:30 EDT (21:30Z) + 60m -> 30m today + 30m Thu from 09:00 EDT (13:00Z) -> 13:30Z
    expect(addBusinessMinutes(iso("2026-10-14T21:30:00Z"), 60, ny).toISOString()).toBe("2026-10-15T13:30:00.000Z");
  });

  it("keeps local opening time across a DST change", () => {
    const ny: BusinessCalendar = { ...ist, timeZone: "America/New_York" };
    // Fri 2026-10-30 17:00 EDT (21:00Z) + 2h. DST ends Sun Nov 1, so Monday 09:00 is EST (14:00Z).
    // 1h on Friday, 1h on Monday -> Mon 10:00 EST = 15:00Z
    expect(addBusinessMinutes(iso("2026-10-30T21:00:00Z"), 120, ny).toISOString()).toBe("2026-11-02T15:00:00.000Z");
  });

  it("treats 24x7 calendars as continuous time", () => {
    const always: BusinessCalendar = { ...ist, is24x7: true };
    expect(addBusinessMinutes(iso("2026-10-17T10:00:00Z"), 90, always).toISOString()).toBe("2026-10-17T11:30:00.000Z");
  });

  it("falls back to wall-clock time when no day is a working day", () => {
    const none: BusinessCalendar = { ...ist, days: weekdays.map((d) => ({ ...d, isWorkingDay: false })) };
    expect(addBusinessMinutes(iso("2026-10-17T10:00:00Z"), 30, none).toISOString()).toBe("2026-10-17T10:30:00.000Z");
  });
});

describe("businessMinutesBetween", () => {
  it("counts only working time", () => {
    // Fri 17:00 IST -> Mon 10:00 IST = 60 + 60
    expect(businessMinutesBetween(iso("2026-10-16T11:30:00Z"), iso("2026-10-19T04:30:00Z"), ist)).toBe(120);
  });

  it("is the inverse of addBusinessMinutes", () => {
    const start = iso("2026-10-14T06:10:00Z");
    for (const m of [1, 45, 300, 541, 2000]) {
      const due = addBusinessMinutes(start, m, ist);
      expect(businessMinutesBetween(start, due, ist)).toBe(m);
    }
  });

  it("returns 0 for reversed ranges", () => {
    expect(businessMinutesBetween(iso("2026-10-19T04:30:00Z"), iso("2026-10-16T11:30:00Z"), ist)).toBe(0);
  });
});

describe("isWithinBusinessHours", () => {
  it("checks the local window", () => {
    expect(isWithinBusinessHours(iso("2026-10-14T04:30:00Z"), ist)).toBe(true); // Wed 10:00 IST
    expect(isWithinBusinessHours(iso("2026-10-14T13:30:00Z"), ist)).toBe(false); // Wed 19:00 IST
    expect(isWithinBusinessHours(iso("2026-10-17T04:30:00Z"), ist)).toBe(false); // Saturday
  });
});

describe("round the clock with weekends and holidays kept out, and special dates", () => {
  it("counts every hour but skips weekends and holidays when told to", () => {
    // Fri 2026-10-16 22:00 IST (16:30Z) + 6h: Sat and Sun skipped -> Mon 04:00 IST (Sun 22:30Z)
    const opts = { ignoreOperationalHours: true, includeWeekends: false, includeHolidays: true };
    expect(addBusinessMinutes(iso("2026-10-16T16:30:00Z"), 360, ist, opts).toISOString()).toBe("2026-10-18T22:30:00.000Z");
    const withHoliday = { ...ist, holidays: [{ date: "2026-10-19", recurring: false }] };
    // Monday is a holiday too -> Tue 04:00 IST
    expect(addBusinessMinutes(iso("2026-10-16T16:30:00Z"), 360, withHoliday, { ...opts, includeHolidays: false }).toISOString()).toBe("2026-10-19T22:30:00.000Z");
  });

  it("uses special hours on a date instead of that weekday's", () => {
    // Wed 2026-10-14 open 13:00-15:00 only; start 10:00 IST, 60 min -> 14:00 IST (08:30Z)
    const cal = { ...ist, exceptions: [{ date: "2026-10-14", isWorkingDay: true, startMinute: 13 * 60, endMinute: 15 * 60 }] };
    expect(addBusinessMinutes(iso("2026-10-14T04:30:00Z"), 60, cal).toISOString()).toBe("2026-10-14T08:30:00.000Z");
    // A closed Wednesday moves the work to Thursday 10:00 IST (04:30Z)
    const closed = { ...ist, exceptions: [{ date: "2026-10-14", isWorkingDay: false, startMinute: 0, endMinute: 0 }] };
    expect(addBusinessMinutes(iso("2026-10-14T04:30:00Z"), 60, closed).toISOString()).toBe("2026-10-15T04:30:00.000Z");
  });
});
