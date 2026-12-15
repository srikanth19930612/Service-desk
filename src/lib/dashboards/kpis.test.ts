// The Helpdesk key numbers: periods, the six measures, and how a change is described.
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { deltaOf, fixedPeriod, formatNumber, kpis, lastDays, median, type KpiRow } from "./kpis";

const ZONE = "Asia/Kolkata";
const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toJSDate();
const NOW = at("2026-12-12T15:00");

describe("the periods", () => {
  it("compares the last days with the same stretch just before, in the desk's zone", () => {
    const p = lastDays(7, NOW, ZONE);
    expect(p.from.toISO()).toBe("2026-12-06T00:00:00.000+05:30");
    expect(p.previousFrom.toISO()).toBe("2026-11-29T00:00:00.000+05:30");
    // Today so far against the same hours a week ago.
    expect(p.previousTo.toISO()).toBe("2026-12-05T15:00:00.000+05:30");
    expect(p.buckets).toHaveLength(7);
    expect(p.bucket).toBe("day");
  });
  it("uses weeks past a month", () => {
    const p = lastDays(90, NOW, ZONE);
    expect(p.bucket).toBe("week");
    expect(p.buckets).toHaveLength(13);
    const m = fixedPeriod(DateTime.fromISO("2026-11-01", { zone: ZONE }), DateTime.fromISO("2026-12-01", { zone: ZONE }));
    expect(m.previousFrom.toISODate()).toBe("2026-10-02");
    expect(m.buckets).toHaveLength(30);
  });
});

describe("the six numbers", () => {
  const rows: KpiRow[] = [
    // Raised this week, resolved within target after 2 hours.
    { createdAt: at("2026-12-10T09:00"), doneAt: at("2026-12-10T11:00"), dueAt: at("2026-12-10T17:00") },
    // Raised this week, resolved late after 30 hours.
    { createdAt: at("2026-12-08T09:00"), doneAt: at("2026-12-09T15:00"), dueAt: at("2026-12-09T09:00") },
    // Raised this week, still open and past its target.
    { createdAt: at("2026-12-11T09:00"), doneAt: null, dueAt: at("2026-12-12T09:00") },
    // Raised last week, still open, not due yet.
    { createdAt: at("2026-12-01T09:00"), doneAt: null, dueAt: at("2026-12-20T09:00") },
    // Raised and resolved last week (in target).
    { createdAt: at("2026-12-02T09:00"), doneAt: at("2026-12-02T10:00"), dueAt: at("2026-12-02T12:00") },
    // Raised last week after the cut-off (later in the day than now): not counted in the previous stretch.
    { createdAt: at("2026-12-05T18:00"), doneAt: at("2026-12-06T10:00"), dueAt: null },
  ];
  const byKey = Object.fromEntries(kpis(rows, lastDays(7, NOW, ZONE), NOW).map((k) => [k.key, k]));

  it("counts what came in and what was finished in each period", () => {
    expect(byKey.received.value).toBe(3);
    expect(byKey.received.previous).toBe(2);
    expect(byKey.resolved.value).toBe(3);
    expect(byKey.resolved.previous).toBe(1);
  });
  it("reads the backlog and the overdue ones at the end of each period", () => {
    expect(byKey.backlog.value).toBe(2);
    expect(byKey.overdue.value).toBe(1);
    // A week ago (5 Dec, 15:00): the 1 Dec request was open, nothing was overdue.
    expect(byKey.backlog.previous).toBe(1);
    expect(byKey.overdue.previous).toBe(0);
    // One value per day, today's last.
    expect(byKey.backlog.spark).toHaveLength(7);
    expect(byKey.backlog.spark.at(-1)).toBe(2);
  });
  it("measures the share within target only over requests that had one", () => {
    // 1 Dec–6 Dec resolved: in target (2 h), late (30 h), and one with no target.
    expect(byKey["sla-met"].value).toBe(50);
    expect(byKey["sla-met"].previous).toBe(100);
    expect(byKey["resolution-time"].value).toBe(16);
  });
  it("lets the list's own counts replace the snapshot", () => {
    const k = kpis(rows, lastDays(7, NOW, ZONE), NOW, { overdue: 5 }).find((x) => x.key === "overdue")!;
    expect(k.value).toBe(5);
    expect(k.spark.at(-1)).toBe(5);
  });
  it("has nothing to say about a period with nothing resolved", () => {
    const k = kpis([], lastDays(7, NOW, ZONE), NOW);
    expect(k.find((x) => x.key === "sla-met")!.value).toBeNull();
    expect(k.find((x) => x.key === "received")!.value).toBe(0);
  });
});

describe("describing a change", () => {
  it("says whether a move is good news", () => {
    expect(deltaOf({ value: 12, previous: 10, unit: "count", better: "down" })).toMatchObject({ text: "20%", direction: "up", tone: "bad" });
    expect(deltaOf({ value: 8, previous: 10, unit: "count", better: "down" })).toMatchObject({ direction: "down", tone: "good" });
    expect(deltaOf({ value: 12, previous: 10, unit: "count", better: "neutral" })!.tone).toBe("neutral");
    expect(deltaOf({ value: 92.5, previous: 90, unit: "percent", better: "up" })).toMatchObject({ text: "2.5 pts", tone: "good" });
    expect(deltaOf({ value: 4, previous: 0, unit: "count", better: "up" })!.text).toBe("+4");
    expect(deltaOf({ value: 10, previous: 10, unit: "count", better: "up" })).toMatchObject({ direction: "flat", tone: "neutral", text: "No change" });
    expect(deltaOf({ value: null, previous: 10, unit: "count", better: "up" })).toBeNull();
    expect(deltaOf({ value: 12, previous: 10, unit: "count", better: "down" }, "last week")!.spoken).toBe("up 20% on last week");
  });
  it("formats numbers for reading", () => {
    expect(formatNumber(1284, "count")).toBe("1,284");
    expect(formatNumber(12900, "count")).toBe("12.9K");
    expect(formatNumber(87.5, "percent")).toBe("87.5%");
    expect(formatNumber(0.5, "hours")).toBe("30 min");
    expect(formatNumber(16, "hours")).toBe("16 h");
    expect(formatNumber(72, "hours")).toBe("3.0 d");
    expect(formatNumber(null, "hours")).toBe("–");
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});
