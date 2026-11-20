// Phase 241: a request conversation's day pills.
import { describe, expect, it } from "vitest";
import { byDay, dayKey, dayLabel } from "./conversation-days";
import { inConversationOrder } from "./conversation-order";

const KOLKATA = "Asia/Kolkata";
// Wednesday 18 November 2026, 11:30 in India.
const NOW = new Date("2026-11-18T06:00:00Z");

describe("a request conversation's day pills", () => {
  it("finds a message's day in the reader's zone", () => {
    // 00:15 on the 18th in India is still the 17th in UTC.
    const lateEvening = new Date("2026-11-17T18:45:00Z");
    expect(dayKey(lateEvening, KOLKATA)).toBe("2026-11-18");
    expect(dayKey(lateEvening, "UTC")).toBe("2026-11-17");
  });

  it("names today and yesterday, and earlier days by their date", () => {
    expect(dayLabel(new Date("2026-11-18T00:30:00Z"), NOW, KOLKATA)).toBe("Today");
    expect(dayLabel(new Date("2026-11-17T12:00:00Z"), NOW, KOLKATA)).toBe("Yesterday");
    expect(dayLabel(new Date("2026-11-16T12:00:00Z"), NOW, KOLKATA)).toBe("16 Nov 2026");
    expect(dayLabel(new Date("2026-11-16T12:00:00Z"), NOW, KOLKATA, "MMM dd, yyyy hh:mm a")).toBe("Nov 16, 2026");
    expect(dayLabel(new Date("2025-12-31T12:00:00Z"), NOW, KOLKATA, "yyyy-MM-dd HH:mm:ss")).toBe("2025-12-31");
  });

  it("counts days at the reader's midnight, not the server's", () => {
    const lateEvening = new Date("2026-11-17T18:45:00Z");
    expect(dayLabel(lateEvening, NOW, KOLKATA)).toBe("Today");
    expect(dayLabel(lateEvening, NOW, "UTC")).toBe("Yesterday");
  });

  it("counts a 23-hour day (summer time starting) as one day", () => {
    // London's clocks went forward on Sunday 29 March 2026.
    const monday = new Date("2026-03-30T12:00:00Z");
    expect(dayLabel(new Date("2026-03-29T12:00:00Z"), monday, "Europe/London")).toBe("Yesterday");
    expect(dayLabel(new Date("2026-03-28T12:00:00Z"), monday, "Europe/London")).toBe("28 Mar 2026");
  });

  it("cuts the conversation into one run per day, in its order either way", () => {
    const items = [
      { id: "mon", at: new Date("2026-11-16T05:00:00Z") },
      { id: "tue1", at: new Date("2026-11-17T04:00:00Z") },
      { id: "tue2", at: new Date("2026-11-17T09:00:00Z") },
      { id: "wed", at: new Date("2026-11-18T05:00:00Z") },
    ];
    const oldest = byDay(inConversationOrder(items, "oldest"), KOLKATA, NOW);
    expect(oldest.map((d) => [d.key, d.label, d.items.map((x) => x.id)])).toEqual([
      ["2026-11-16", "16 Nov 2026", ["mon"]],
      ["2026-11-17", "Yesterday", ["tue1", "tue2"]],
      ["2026-11-18", "Today", ["wed"]],
    ]);
    const newest = byDay(inConversationOrder(items, "newest"), KOLKATA, NOW);
    expect(newest.map((d) => [d.label, d.items.map((x) => x.id)])).toEqual([
      ["Today", ["wed"]],
      ["Yesterday", ["tue2", "tue1"]],
      ["16 Nov 2026", ["mon"]],
    ]);
    expect(byDay([], KOLKATA, NOW)).toEqual([]);
  });
});
