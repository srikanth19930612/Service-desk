// Phase 384: the forecast, the heatmap, the backlog by age and the workload.
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { ageBuckets, dailyCounts, forecastWeekdays, heatmapCells, missedShare, stepOf, workloadRows } from "./analytics";

const ZONE = "Asia/Kolkata";
const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toJSDate();

describe("the forecast", () => {
  it("averages the same weekday over the last 4 weeks, with their range", () => {
    // 28 days ending yesterday; Mondays (every 7th from index 0 when day 0 is a Monday) are busy.
    const history = Array.from({ length: 28 }, (_, i) => (i % 7 === 0 ? [10, 12, 14, 16][Math.floor(i / 7)] : 2));
    const first = DateTime.fromISO("2026-12-14", { zone: ZONE }); // a Monday, 4 weeks after the first day
    const f = forecastWeekdays(history, first);
    expect(f).toHaveLength(7);
    expect(f[0]).toMatchObject({ expected: 13, low: 10, high: 16 });
    expect(f[0].day.weekday).toBe(1);
    expect(f[1]).toMatchObject({ expected: 2, low: 2, high: 2 });
    expect(() => forecastWeekdays([1, 2], first)).toThrow();
  });
  it("counts per day in the desk's zone", () => {
    const from = DateTime.fromISO("2026-12-10", { zone: ZONE });
    // 23:30 in India on the 10th is still the 10th, though it is the 10th's evening in UTC too.
    expect(dailyCounts([at("2026-12-10T23:30"), at("2026-12-11T00:10"), at("2026-12-09T12:00"), at("2026-12-11T09:00")], from, 2)).toEqual([1, 2]);
  });
});

describe("the heatmap", () => {
  it("counts raised and missed per weekday and hour", () => {
    const now = at("2026-12-12T15:00");
    const cells = heatmapCells(
      [
        // Monday 9:xx: one in target, one late, one open past its target.
        { createdAt: at("2026-12-07T09:10"), doneAt: at("2026-12-07T10:00"), dueAt: at("2026-12-07T12:00") },
        { createdAt: at("2026-12-07T09:40"), doneAt: at("2026-12-08T10:00"), dueAt: at("2026-12-07T12:00") },
        { createdAt: at("2026-12-07T09:50"), doneAt: null, dueAt: at("2026-12-10T12:00") },
        // Sunday 22:xx with no target.
        { createdAt: at("2026-12-06T22:05"), doneAt: null, dueAt: null },
      ],
      ZONE,
      now,
    );
    expect(cells).toHaveLength(7 * 24);
    const mon9 = cells.find((c) => c.weekday === 1 && c.hour === 9)!;
    expect(mon9).toMatchObject({ raised: 3, missed: 2 });
    expect(missedShare(mon9)).toBeCloseTo(2 / 3);
    const sun22 = cells.find((c) => c.weekday === 7 && c.hour === 22)!;
    expect(sun22).toMatchObject({ raised: 1, missed: 0 });
    expect(missedShare(sun22)).toBeNull();
  });
  it("steps colours, keeping the lowest for nothing", () => {
    expect(stepOf(0, 10, 5)).toBe(0);
    expect(stepOf(1, 10, 5)).toBe(1);
    expect(stepOf(10, 10, 5)).toBe(4);
    expect(stepOf(5, 0, 5)).toBe(0);
  });
});

describe("the backlog by age", () => {
  it("puts each open request in a bucket of calendar days, with the days to list", () => {
    const today = DateTime.fromISO("2026-12-12T15:00", { zone: ZONE });
    const b = ageBuckets([at("2026-12-12T08:00"), at("2026-12-11T23:00"), at("2026-12-06T10:00"), at("2026-12-05T10:00"), at("2026-11-01T10:00")], today);
    expect(b.map((x) => x.value)).toEqual([1, 1, 1, 1, 0, 1]);
    expect(b[1]).toMatchObject({ key: "1-2d", from: "2026-12-10", to: "2026-12-11" });
    expect(b[5]).toMatchObject({ key: "older", from: null, to: "2026-11-14" });
  });
});

describe("the workload", () => {
  it("compares each technician with the team's average, leaving the unassigned out of it", () => {
    const now = at("2026-12-12T15:00");
    const r = (technicianId: string | null, name: string | null, days: number, overdue = false) => ({ technicianId, name, createdAt: new Date(now.getTime() - days * 86_400_000), overdue });
    const { rows, average } = workloadRows([r("a", "Priya", 1, true), r("a", "Priya", 9), r("a", "Priya", 2), r("a", "Priya", 3), r("b", "Rahul", 1), r(null, null, 5), r(null, null, 6), r(null, null, 7)], now);
    expect(average).toBe(2.5);
    expect(rows.map((x) => [x.name, x.open, x.overdue, x.ratio, x.oldestDays])).toEqual([
      ["Priya", 4, 1, 1.6, 9],
      ["Unassigned", 3, 0, 0, 7],
      ["Rahul", 1, 0, 0.4, 1],
    ]);
  });
});
