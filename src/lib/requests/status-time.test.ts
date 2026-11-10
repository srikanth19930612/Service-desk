import { describe, expect, it } from "vitest";
import { formatSpan, timeInStatus } from "./status-time";

const t = (h: number) => new Date(Date.UTC(2026, 9, 18, h));

describe("time in status", () => {
  it("adds up each stay, counting returns as new visits, up to now", () => {
    const rows = timeInStatus(
      t(0),
      [
        { at: t(2), from: "Open", to: "In progress" },
        { at: t(5), from: "In progress", to: "On hold" },
        { at: t(6), from: "On hold", to: "In progress" },
        { at: t(8), from: "In progress", to: "Resolved" },
      ],
      "Resolved",
      t(10),
    );
    expect(rows).toEqual([
      { status: "In progress", ms: 5 * 3_600_000, visits: 2, current: false },
      { status: "Open", ms: 2 * 3_600_000, visits: 1, current: false },
      { status: "Resolved", ms: 2 * 3_600_000, visits: 1, current: true },
      { status: "On hold", ms: 1 * 3_600_000, visits: 1, current: false },
    ]);
  });

  it("puts all the time in the current status when it never changed", () => {
    expect(timeInStatus(t(0), [], "Open", t(3))).toEqual([{ status: "Open", ms: 3 * 3_600_000, visits: 1, current: true }]);
    expect(formatSpan(26 * 3_600_000 + 5 * 60_000)).toBe("1d 2h");
    expect(formatSpan(70 * 60_000)).toBe("1h 10m");
  });
});
