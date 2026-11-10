import { describe, expect, it } from "vitest";
import { dayNumber, layoutWeek } from "./calendar-bars";

describe("calendar bars", () => {
  it("counts days across months and years", () => {
    expect(dayNumber("2024-01-01") - dayNumber("2023-12-31")).toBe(1);
    expect(dayNumber("2024-03-01") - dayNumber("2024-02-28")).toBe(2);
  });

  it("clips items to the week and says when they go on", () => {
    const [bar] = layoutWeek("2024-01-07", [{ start: "2024-01-01", end: "2024-01-15", data: "RL-3" }]);
    expect(bar).toEqual({ data: "RL-3", col: 0, span: 7, lane: 0, fromBefore: true, toAfter: true });
    const [mid] = layoutWeek("2024-01-07", [{ start: "2024-01-09", end: "2024-01-10", data: "x" }]);
    expect(mid).toMatchObject({ col: 2, span: 2, fromBefore: false, toAfter: false });
  });

  it("leaves out items outside the week and treats an end before the start as one day", () => {
    expect(layoutWeek("2024-01-07", [{ start: "2024-01-14", end: "2024-01-20", data: 1 }])).toEqual([]);
    expect(layoutWeek("2024-01-07", [{ start: "2024-01-08", end: "2024-01-01", data: 1 }])[0]).toMatchObject({ col: 1, span: 1 });
  });

  it("stacks overlapping items and reuses a lane once it is free", () => {
    const bars = layoutWeek("2024-01-07", [
      { start: "2024-01-07", end: "2024-01-08", data: "a" },
      { start: "2024-01-07", end: "2024-01-13", data: "long" },
      { start: "2024-01-10", end: "2024-01-11", data: "c" },
    ]);
    const lane = (d: string) => bars.find((b) => b.data === d)!.lane;
    // The longer of the two starting together goes first.
    expect(lane("long")).toBe(0);
    expect(lane("a")).toBe(1);
    expect(lane("c")).toBe(1);
  });

  it("lays out a single day for a one-day view", () => {
    expect(layoutWeek("2024-01-09", [{ start: "2024-01-01", end: "2024-01-31", data: 1 }], 1)[0]).toMatchObject({ col: 0, span: 1, fromBefore: true, toAfter: true });
  });
});
