import { describe, expect, it } from "vitest";
import { fromLocalInput, toLocalInput } from "./local-time";

describe("datetime-local fields", () => {
  it("read and write wall-clock time in the given zone, not the server's", () => {
    expect(fromLocalInput("2026-10-20T09:30", "Asia/Kolkata").toISOString()).toBe("2026-10-20T04:00:00.000Z");
    // A summer time that happens once (01:30 on the night clocks go back happens twice, and
    // which one luxon picks depends on today's offset).
    expect(fromLocalInput("2026-07-01T01:30", "Europe/London").toISOString()).toBe("2026-07-01T00:30:00.000Z");
    expect(toLocalInput(new Date("2026-10-20T04:00:00Z"), "Asia/Kolkata")).toBe("2026-10-20T09:30");
    expect(toLocalInput(null)).toBe("");
    expect(Number.isNaN(fromLocalInput("not a date", "UTC").getTime())).toBe(true);
  });
});
