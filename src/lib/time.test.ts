import { describe, expect, it } from "vitest";
import { formatDuration, formatMinutes } from "./time";

describe("formatMinutes", () => {
  it("pads hours and minutes", () => {
    expect(formatMinutes(540)).toBe("09:00");
    expect(formatMinutes(1085)).toBe("18:05");
  });
});

describe("formatDuration", () => {
  it("omits zero parts", () => {
    expect(formatDuration(0)).toBe("0m");
    expect(formatDuration(61)).toBe("1h 1m");
    expect(formatDuration(1440)).toBe("1d");
    expect(formatDuration(1500)).toBe("1d 1h");
  });

  it("keeps the sign for overdue durations", () => {
    expect(formatDuration(-90)).toBe("-1h 30m");
  });
});
