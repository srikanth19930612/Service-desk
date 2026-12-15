// Phase 385: the dashboard's period and what it is compared with.
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { dashboardRange } from "./range";

const ZONE = "Asia/Kolkata";
const NOW = DateTime.fromISO("2026-12-12T15:00", { zone: ZONE }).toJSDate();
const iso = (d: DateTime) => d.toISO();

describe("the dashboard's period", () => {
  it("defaults to the last 7 days against the 7 days before", () => {
    for (const sp of [{}, { period: "nope" }, { period: "custom" }, { period: "custom", start: "2026-12-10", end: "2026-12-01" }]) {
      const r = dashboardRange(sp, NOW, ZONE);
      expect(r.range).toBe("7d");
      expect(r.label).toBe("Last 7 days");
      expect(r.compareName).toBe("the 7 days before");
      expect(r.params).toEqual({});
    }
  });
  it("reads the fixed choices", () => {
    const m = dashboardRange({ period: "30d" }, NOW, ZONE);
    expect(m.from).toBe("2026-11-13");
    expect(m.to).toBe("2026-12-12");
    expect(m.compareName).toBe("the 30 days before");
    const t = dashboardRange({ period: "this-month" }, NOW, ZONE);
    expect(iso(t.period.from)).toBe("2026-12-01T00:00:00.000+05:30");
    expect(iso(t.period.previousFrom)).toBe("2026-11-01T00:00:00.000+05:30");
    expect(iso(t.period.previousTo)).toBe("2026-11-12T15:00:00.000+05:30");
    const l = dashboardRange({ period: "last-month" }, NOW, ZONE);
    expect(l.label).toBe("Last month (November)");
    expect([l.from, l.to]).toEqual(["2026-11-01", "2026-11-30"]);
    expect(iso(l.period.previousFrom)).toBe("2026-10-01T00:00:00.000+05:30");
    expect(l.period.buckets).toHaveLength(30);
  });
  it("takes custom days, both included, up to today and a year long", () => {
    const c = dashboardRange({ period: "custom", start: "2026-12-01", end: "2026-12-05" }, NOW, ZONE);
    expect(c.label).toBe("1–5 Dec 2026");
    expect(iso(c.period.to)).toBe("2026-12-06T00:00:00.000+05:30");
    expect(iso(c.period.previousFrom)).toBe("2026-11-26T00:00:00.000+05:30");
    expect(c.params).toEqual({ period: "custom", start: "2026-12-01", end: "2026-12-05" });
    // An end in the future stops at now; the fields keep the days asked for.
    const f = dashboardRange({ period: "custom", start: "2026-12-10", end: "2026-12-20" }, NOW, ZONE);
    expect(iso(f.period.to)).toBe("2026-12-12T15:00:00.000+05:30");
    expect(f.to).toBe("2026-12-20");
    expect(dashboardRange({ period: "custom", start: "2025-01-01", end: "2026-12-01" }, NOW, ZONE).range).toBe("7d");
    expect(dashboardRange({ period: "custom", start: "2026-12-20", end: "2026-12-25" }, NOW, ZONE).range).toBe("7d");
  });
  it("compares with last year, or with nothing", () => {
    const y = dashboardRange({ period: "30d", compare: "year" }, NOW, ZONE);
    expect(iso(y.period.previousFrom)).toBe("2025-11-13T00:00:00.000+05:30");
    expect(y.compareName).toBe("the same days last year");
    expect(y.params).toEqual({ period: "30d", compare: "year" });
    expect(dashboardRange({ compare: "none" }, NOW, ZONE).compareName).toBeNull();
  });
});
