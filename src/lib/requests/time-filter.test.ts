// Phase 238: the request list's Time Filter: the reference's choices, the periods they keep, the
// older choices still read from links, and each person's saved choice.
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { effectiveTimeFilter, isSavedTimeFilter, isTimeFilterKey, savedTimeFilterOf, TIME_FILTERS, timeFilterLabel, timeFilterSpan, withTimeFilter, type TimeFilterKey } from "./time-filter";

const ZONE = "Asia/Kolkata";
// A Wednesday, mid-morning.
const NOW = DateTime.fromISO("2026-11-18T10:30", { zone: ZONE }).toJSDate();
const at = (d: Date | undefined) => (d ? DateTime.fromJSDate(d, { zone: ZONE }).toFormat("yyyy-MM-dd HH:mm") : null);
const span = (range: TimeFilterKey | "", first = 1, from = "", to = "") => {
  const s = timeFilterSpan({ range, from, to }, NOW, ZONE, first);
  return s ? [at(s.gte), at(s.lt)] : null;
};

describe("the request list's Time Filter", () => {
  it("offers the reference's choices in its order, All last", () => {
    expect(Object.values(TIME_FILTERS)).toEqual(["Last 30 days", "Last 24 hours", "This week", "Last week", "Last 90 days", "This month", "This quarter", "This year", "Last quarter", "Last year", "All"]);
  });

  it("keeps the last N days up to the end of today, and the last 24 hours to the minute", () => {
    expect(span("last30")).toEqual(["2026-10-20 00:00", "2026-11-19 00:00"]);
    expect(span("last90")).toEqual(["2026-08-21 00:00", "2026-11-19 00:00"]);
    expect(span("last_24_hours")).toEqual(["2026-11-17 10:30", null]);
  });

  it("keeps whole weeks from the desk's first weekday", () => {
    expect(span("this_week")).toEqual(["2026-11-16 00:00", "2026-11-23 00:00"]);
    expect(span("last_week")).toEqual(["2026-11-09 00:00", "2026-11-16 00:00"]);
    // Weeks starting on Sunday (luxon's 7).
    expect(span("this_week", 7)).toEqual(["2026-11-15 00:00", "2026-11-22 00:00"]);
    expect(span("last_week", 7)).toEqual(["2026-11-08 00:00", "2026-11-15 00:00"]);
  });

  it("keeps whole months, quarters and years", () => {
    expect(span("this_month")).toEqual(["2026-11-01 00:00", "2026-12-01 00:00"]);
    expect(span("this_quarter")).toEqual(["2026-10-01 00:00", "2027-01-01 00:00"]);
    expect(span("last_quarter")).toEqual(["2026-07-01 00:00", "2026-10-01 00:00"]);
    expect(span("this_year")).toEqual(["2026-01-01 00:00", "2027-01-01 00:00"]);
    expect(span("last_year")).toEqual(["2025-01-01 00:00", "2026-01-01 00:00"]);
  });

  it("still reads the older choices and the custom range from the address", () => {
    expect(span("today")).toEqual(["2026-11-18 00:00", "2026-11-19 00:00"]);
    expect(span("yesterday")).toEqual(["2026-11-17 00:00", "2026-11-18 00:00"]);
    expect(span("last7")).toEqual(["2026-11-12 00:00", "2026-11-19 00:00"]);
    expect(span("last_month")).toEqual(["2026-10-01 00:00", "2026-11-01 00:00"]);
    expect(span("custom", 1, "2026-10-01", "2026-10-01")).toEqual(["2026-10-01 00:00", "2026-10-02 00:00"]);
    expect(span("custom")).toBeNull();
    expect(timeFilterLabel("today")).toBe("Today");
    expect(timeFilterLabel("custom", "2026-10-01")).toBe("2026-10-01 – …");
    expect(timeFilterLabel("last90")).toBe("Last 90 days");
  });

  it("keeps every request on All or when nothing is chosen", () => {
    expect(span("all")).toBeNull();
    expect(span("")).toBeNull();
  });

  it("knows its keys, own ones only, and saves only the menu's", () => {
    expect(isTimeFilterKey("last_quarter")).toBe(true);
    expect(isTimeFilterKey("today")).toBe(true);
    expect(isTimeFilterKey("toString")).toBe(false);
    expect(isSavedTimeFilter("last_quarter")).toBe(true);
    expect(isSavedTimeFilter("today")).toBe(false);
    expect(isSavedTimeFilter("custom")).toBe(false);
  });
});

describe("a person's choice", () => {
  it("is All until they choose, and ignores what it does not know", () => {
    expect(savedTimeFilterOf(null, "requests")).toBe("all");
    expect(savedTimeFilterOf({ requests: "last90" }, "requests")).toBe("last90");
    expect(savedTimeFilterOf({ requests: "custom" }, "requests")).toBe("all");
    expect(savedTimeFilterOf(["last90"], "requests")).toBe("all");
  });

  it("is stored per list, All leaving the list out", () => {
    expect(withTimeFilter(null, "requests", "this_week")).toEqual({ requests: "this_week" });
    expect(withTimeFilter({ requests: "last90", stray: "x" }, "requests", "all")).toEqual({});
    expect(withTimeFilter({ requests: "bogus" }, "requests", "last_year")).toEqual({ requests: "last_year" });
  });

  it("gives way to a range in the address, and never filters the trash", () => {
    expect(effectiveTimeFilter({ view: "open", range: "", from: "", to: "" }, "last90")).toEqual({ range: "last90", from: "", to: "" });
    expect(effectiveTimeFilter({ view: "open", range: "today", from: "", to: "" }, "last90")).toEqual({ range: "today", from: "", to: "" });
    expect(effectiveTimeFilter({ view: "open", range: "custom", from: "2026-10-01", to: "" }, "last90")).toEqual({ range: "custom", from: "2026-10-01", to: "" });
    expect(effectiveTimeFilter({ view: "trash", range: "", from: "", to: "" }, "last90")).toEqual({ range: "all", from: "", to: "" });
  });
});
