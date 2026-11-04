import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { approvedPeriodRange, calendarPeriod } from "./calendar-period";

const zone = "Asia/Kolkata";
const now = DateTime.fromISO("2026-10-31T15:00", { zone });
const iso = (d: Date) => DateTime.fromJSDate(d, { zone }).toISODate();

describe("calendar period", () => {
  it("runs a month in whole weeks from the first day of the week", () => {
    // January 2024 starts on a Monday and ends on a Wednesday.
    const sunday = calendarPeriod({ date: "2024-01" }, zone, 7, now);
    expect(sunday.gridStart.toISODate()).toBe("2023-12-31");
    expect(sunday.gridEnd.toISODate()).toBe("2024-02-04");
    expect(sunday.weeks).toHaveLength(5);
    expect(sunday.title).toBe("January 2024");
    const monday = calendarPeriod({ date: "2024-01-17" }, zone, 1, now);
    expect(monday.gridStart.toISODate()).toBe("2024-01-01");
    expect(monday.previous).toBe("2023-12-17");
    expect(monday.next).toBe("2024-02-17");
  });

  it("shows the asked day's week, and today when no date is given", () => {
    const week = calendarPeriod({ view: "week", date: "2024-01-03" }, zone, 7, now);
    expect(week.gridStart.toISODate()).toBe("2023-12-31");
    expect(week.weeks).toHaveLength(1);
    expect(week.title).toBe("31 December 2023 – 6 January 2024");
    expect(week.next).toBe("2024-01-10");
    expect(calendarPeriod({ view: "week", date: "nonsense" }, zone, 1, now).gridStart.toISODate()).toBe("2026-10-26");
  });
});

describe("approved changes periods", () => {
  it("cover today, weeks, months and the next days", () => {
    const r = (k: Parameters<typeof approvedPeriodRange>[0]) => {
      const { from, to } = approvedPeriodRange(k, now, 1);
      return [iso(from), iso(to)];
    };
    expect(r("today")).toEqual(["2026-10-31", "2026-11-01"]);
    expect(r("this_week")).toEqual(["2026-10-26", "2026-11-02"]);
    expect(r("next_week")).toEqual(["2026-11-02", "2026-11-09"]);
    expect(r("this_month")).toEqual(["2026-10-01", "2026-11-01"]);
    expect(r("next_month")).toEqual(["2026-11-01", "2026-12-01"]);
    expect(r("next_15")).toEqual(["2026-10-31", "2026-11-15"]);
  });
});
