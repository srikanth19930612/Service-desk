import { afterEach, describe, expect, it } from "vitest";
import { isTimeZone, setDateTimeFormat, setPersonalDateTimeFormat, setPersonalTimeZone } from "./date-format";
import { appTimeZone, formatDateTime, formatDateTimeFor, formatDuration, formatMinutes, viewerTimeZone, zoneOf } from "./time";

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

describe("the viewer's time zone", () => {
  const when = new Date("2026-10-31T09:05:00Z");

  afterEach(() => {
    setDateTimeFormat("default");
    setPersonalTimeZone(null);
  });

  it("is the organisation's outside a page render, and a known zone or nothing", () => {
    // The per-request box only holds in a render (React's cache); here it is always empty.
    expect(viewerTimeZone()).toBe(appTimeZone());
    setPersonalTimeZone("Asia/Tokyo");
    expect(formatDateTime(when, viewerTimeZone(), "yyyy-MM-dd HH:mm:ss")).toBe(formatDateTime(when, appTimeZone(), "yyyy-MM-dd HH:mm:ss"));
    expect(formatDateTime(when, "Asia/Tokyo", "yyyy-MM-dd HH:mm:ss")).toBe("2026-10-31 18:05:00");
    expect(isTimeZone("UTC")).toBe(true);
    expect(isTimeZone("Asia/Tokyo")).toBe(true);
    expect(isTimeZone("Mars/Olympus")).toBe(false);
    expect(isTimeZone("")).toBe(false);
  });

  it("is what a person's actions parse with, and what their own mails show", () => {
    expect(zoneOf({ timeZone: "Europe/Paris" })).toBe("Europe/Paris");
    expect(zoneOf({ timeZone: null })).toBe(appTimeZone());
    expect(zoneOf(undefined)).toBe(appTimeZone());
    setDateTimeFormat("yyyy-MM-dd HH:mm:ss");
    expect(formatDateTimeFor({ timeZone: "Europe/Paris" }, when)).toBe("2026-10-31 10:05:00");
    expect(formatDateTimeFor({ timeZone: "Europe/Paris" }, when, "UTC")).toBe("2026-10-31 09:05:00");
  });
});

