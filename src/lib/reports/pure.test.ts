import { describe, expect, it } from "vitest";
import { bucketize } from "./buckets";
import { decodeConfig, encodeConfig } from "./config";

describe("report buckets", () => {
  it("counts per month in the stated zone and fills empty months", () => {
    // 2026-01-31 20:00 UTC is already 1 February in Kolkata.
    const dates = [new Date("2026-01-10T00:00:00Z"), new Date("2026-01-31T20:00:00Z"), new Date("2026-03-05T00:00:00Z")];
    expect(bucketize(dates, "month", "Asia/Kolkata").map((b) => [b.label, b.value])).toEqual([
      ["Jan 2026", 1],
      ["Feb 2026", 1],
      ["Mar 2026", 1],
    ]);
    expect(bucketize(dates, "month", "UTC").map((b) => b.value)).toEqual([2, 0, 1]);
  });

  it("uses Monday weeks and honours an explicit range", () => {
    const b = bucketize([new Date("2026-10-14T12:00:00Z")], "week", "UTC", new Date("2026-10-01T00:00:00Z"), new Date("2026-10-20T00:00:00Z"));
    expect(b.map((x) => [x.key, x.value])).toEqual([
      ["2026-09-28", 0],
      ["2026-10-05", 0],
      ["2026-10-12", 1],
      ["2026-10-19", 0],
    ]);
    expect(bucketize([], "day", "UTC")).toEqual([]);
  });
});

describe("report config", () => {
  it("round-trips through the URL and rejects junk", () => {
    const c = decodeConfig(encodeConfig({ dataset: "requests", type: "summary", groupBy: "group", measure: "count", interval: "month", columns: [], filters: {}, period: "30d", drill: [] }));
    expect(c?.groupBy).toBe("group");
    expect(decodeConfig("not-base64-json")).toBeNull();
    expect(decodeConfig(Buffer.from(JSON.stringify({ dataset: "x", type: "drop table" })).toString("base64url"))).toBeNull();
  });
});


describe("schedule timing", async () => {
  const { nextRunAfter } = await import("./schedule-time");
  it("finds the next daily, weekly and monthly run in the schedule's zone", () => {
    const after = new Date("2026-10-17T03:00:00Z"); // Saturday 08:30 in Kolkata
    expect(nextRunAfter({ frequency: "DAILY", day: 1, hour: 8, timeZone: "Asia/Kolkata" }, after).toISOString()).toBe("2026-10-18T02:30:00.000Z");
    expect(nextRunAfter({ frequency: "DAILY", day: 1, hour: 9, timeZone: "Asia/Kolkata" }, after).toISOString()).toBe("2026-10-17T03:30:00.000Z");
    expect(nextRunAfter({ frequency: "WEEKLY", day: 1, hour: 8, timeZone: "Asia/Kolkata" }, after).toISOString()).toBe("2026-10-19T02:30:00.000Z");
    expect(nextRunAfter({ frequency: "MONTHLY", day: 1, hour: 8, timeZone: "Asia/Kolkata" }, after).toISOString()).toBe("2026-11-01T02:30:00.000Z");
  });
  it("keeps wall-clock time across a daylight-saving change", () => {
    const r = nextRunAfter({ frequency: "WEEKLY", day: 1, hour: 8, timeZone: "Europe/London" }, new Date("2026-10-20T00:00:00Z"));
    expect(r.toISOString()).toBe("2026-10-26T08:00:00.000Z");
  });
});
