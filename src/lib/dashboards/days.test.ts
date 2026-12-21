// Phase 396: the fast day counts give what the time-zone library gives row by row.
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { ageBuckets, AGE_BUCKETS, dailyCounts, workloadOf, workloadRows } from "./analytics";
import { countByDay } from "./days";

/** Dates at random (the same ones each run), and the awkward ones: midnights and a millisecond either side. */
function sample(from: DateTime, days: number, n: number): Date[] {
  let seed = 396;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const start = from.toMillis();
  const span = from.plus({ days }).toMillis() - start;
  const out = Array.from({ length: n }, () => new Date(start - 0.2 * span + Math.floor(next() * 1.4 * span)));
  for (let i = -1; i <= days + 1; i++) for (const ms of [-1, 0, 1]) out.push(new Date(from.plus({ days: i }).startOf("day").toMillis() + ms));
  return out;
}

describe.each([
  ["Asia/Kolkata", "2026-11-20"],
  // Clocks change inside these: days of 23 and 25 hours, one of them at midnight.
  ["Europe/London", "2026-10-15"],
  ["America/New_York", "2026-03-01"],
  ["America/Sao_Paulo", "2018-10-25"],
])("days in %s", (zone, day) => {
  const from = DateTime.fromISO(day, { zone }).startOf("day");
  const dates = sample(from, 30, 600);
  const days = Array.from({ length: 30 }, (_, i) => from.plus({ days: i }));

  it("counts each day as asking for each date's own day does", () => {
    const own = dates.map((x) => DateTime.fromJSDate(x, { zone }).toISODate());
    const slow = days.map((d) => own.filter((x) => x === d.toISODate()).length);
    expect(countByDay(dates, days)).toEqual(slow);
    expect(dailyCounts(dates, from, 30)).toEqual(slow);
    expect(slow.reduce((a, b) => a + b, 0)).toBeGreaterThan(300);
  });

  it("puts open requests in the same age groups", () => {
    const today = from.plus({ days: 30, hours: 9 });
    const start = today.startOf("day");
    const slow = new Map<string, number>();
    for (const d of dates) {
      const age = Math.max(0, Math.round(start.diff(DateTime.fromJSDate(d, { zone }).startOf("day"), "days").days));
      const b = AGE_BUCKETS.find((x) => age >= x.fromDays && (x.toDays === null || age <= x.toDays))!;
      slow.set(b.key, (slow.get(b.key) ?? 0) + 1);
    }
    expect(ageBuckets(dates, today).map((b) => b.value)).toEqual(AGE_BUCKETS.map((b) => slow.get(b.key) ?? 0));
  });
});

describe("the edges", () => {
  // Row by row this would take about half a minute, with the web server answering nobody meanwhile. The limit is generous
  // so that a busy machine does not fail it.
  it("counts 50,000 dates in well under a second", () => {
    const from = DateTime.fromISO("2026-12-01", { zone: "Asia/Kolkata" });
    const dates = Array.from({ length: 50_000 }, (_, i) => new Date(from.toMillis() + i * 30_000));
    const t = performance.now();
    const days = Array.from({ length: 20 }, (_, i) => from.plus({ days: i }));
    expect(countByDay(dates, days).reduce((a, b) => a + b, 0)).toBe(50_000);
    ageBuckets(dates, from.plus({ days: 20 }));
    expect(performance.now() - t).toBeLessThan(1000);
  });

  it("counts nothing for no days", () => {
    expect(countByDay([new Date()], [])).toEqual([]);
  });

  it("reads the workload the same from the database's counts as from the rows", () => {
    const now = new Date("2026-12-21T09:00:00Z");
    const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
    const rows = [
      { technicianId: "a", name: "Asha", createdAt: ago(9), overdue: true },
      { technicianId: "a", name: "Asha", createdAt: ago(2), overdue: false },
      { technicianId: "b", name: "Bala", createdAt: ago(1), overdue: false },
      { technicianId: null, name: null, createdAt: ago(5), overdue: true },
    ];
    expect(
      workloadOf(
        [
          { technicianId: null, name: null, open: 1, overdue: 1, oldest: ago(5) },
          { technicianId: "b", name: "Bala", open: 1, overdue: 0, oldest: ago(1) },
          { technicianId: "a", name: "Asha", open: 2, overdue: 1, oldest: ago(9) },
        ],
        now,
      ),
    ).toEqual(workloadRows(rows, now));
  });
});
