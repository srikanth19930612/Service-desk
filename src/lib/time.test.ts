import { afterEach, describe, expect, it } from "vitest";
import { setDateTimeFormat, setPersonalDateTimeFormat } from "./date-format";
import { formatDateTime, formatDateTimeFor, formatDuration, formatMinutes } from "./time";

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

describe("a date as one person reads it", () => {
  const when = new Date("2026-10-31T09:05:00Z");

  afterEach(() => {
    setDateTimeFormat("default");
    setPersonalDateTimeFormat(null);
  });

  it("uses their own format, else the organisation's", () => {
    setDateTimeFormat("dd-MM-yyyy HH:mm:ss");
    expect(formatDateTimeFor({ dateTimeFormat: "yyyy-MM-dd HH:mm:ss" }, when, "UTC")).toBe("2026-10-31 09:05:00");
    expect(formatDateTimeFor({ dateTimeFormat: null }, when, "UTC")).toBe("31-10-2026 09:05:00");
    expect(formatDateTimeFor(null, when, "UTC")).toBe("31-10-2026 09:05:00");
    // A format that is no longer offered falls back too.
    expect(formatDateTimeFor({ dateTimeFormat: "bogus" }, when, "UTC")).toBe("31-10-2026 09:05:00");
    expect(formatDateTimeFor({ dateTimeFormat: "default" }, when, "UTC")).toBe(formatDateTime(when, "UTC", "default"));
  });
});

