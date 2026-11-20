import { afterEach, describe, expect, it } from "vitest";
import { DATE_ONLY_FORMATS, DATE_TIME_FORMATS, setDateTimeFormat, setPersonalDateTimeFormat, TIME_ONLY_FORMATS } from "./date-format";
import { toLuxonFormat } from "./reports/format";
import { dateTimeFormatExample, formatDate, formatDateTime, formatTime } from "./time";

// Sunday 25 October 2026, 11:38:01 in India.
const D = new Date("2026-10-25T06:08:01Z");
const ZONE = "Asia/Kolkata";

afterEach(() => setDateTimeFormat("default"));

describe("the organisation's date and time format", () => {
  it("keeps the usual form by default, and for anything unknown", () => {
    expect(formatDateTime(D, ZONE)).toBe("25 Oct 2026, 11:38 am");
    setDateTimeFormat("not a format");
    expect(formatDateTime(D, ZONE)).toBe("25 Oct 2026, 11:38 am");
    expect(formatDateTime(null)).toBe("—");
  });

  it("shows dates in the chosen pattern, in the given zone", () => {
    setDateTimeFormat("MMM dd, yyyy hh:mm a");
    expect(formatDateTime(D, ZONE)).toBe("Oct 25, 2026 11:38 AM");
    setDateTimeFormat("dd-MM-yyyy HH:mm:ss");
    expect(formatDateTime(D, ZONE)).toBe("25-10-2026 11:38:01");
    expect(formatDateTime(D, "UTC")).toBe("25-10-2026 06:08:01");
    setDateTimeFormat("EEE, dd MMM yyyy HH:mm:ss");
    expect(formatDateTime(D, ZONE)).toBe("Sun, 25 Oct 2026 11:38:01");
  });

  it("offers only patterns reports understand", () => {
    for (const f of DATE_TIME_FORMATS) if (f !== "default") expect(toLuxonFormat(f).ok, f).toBe(true);
  });

  it("shows each format as the pickers list it", () => {
    expect(dateTimeFormatExample("default", D, ZONE)).toBe("Standard: 25 Oct 2026, 11:38 am");
    expect(dateTimeFormatExample("yyyy-MM-dd HH:mm:ss", D, ZONE)).toBe("2026-10-25 11:38:01");
  });

  it("Phase 241: shows a day on its own in every format, without its time", () => {
    expect(formatDate(D, ZONE)).toBe("25 Oct 2026");
    expect(formatDate(null)).toBe("—");
    const days = Object.fromEntries(DATE_TIME_FORMATS.filter((f) => f !== "default").map((f) => [f, formatDate(D, ZONE, f)]));
    expect(days).toEqual({
      "MMM dd, yyyy hh:mm a": "Oct 25, 2026",
      "EEE, dd MMM yyyy HH:mm:ss": "Sun, 25 Oct 2026",
      "yy-MM-dd HH:mm:ss": "26-10-25",
      "HH:mm:ss, yyyy.MM.dd": "2026.10.25",
      "HH:mm:ss, yyyy.MMM.dd": "2026.Oct.25",
      "EEE, MMM dd HH:mm:ss z yyyy": "Sun, Oct 25 2026",
      "MM-dd-yyyy HH:mm:ss": "10-25-2026",
      "dd-MM-yyyy HH:mm:ss": "25-10-2026",
      "yyyy-MM-dd HH:mm:ss": "2026-10-25",
      "dd/MM/yyyy HH:mm": "25/10/2026",
      "MM/dd/yyyy hh:mm a": "10/25/2026",
    });
    for (const p of Object.values(DATE_ONLY_FORMATS)) expect(toLuxonFormat(p).ok, p).toBe(true);
    // The organisation's format is the one used unless another is given.
    setDateTimeFormat("dd/MM/yyyy HH:mm");
    expect(formatDate(D, ZONE)).toBe("25/10/2026");
  });

  it("Phase 243: shows a time on its own in every format, without its day", () => {
    expect(formatTime(D, ZONE)).toBe("11:38 am");
    expect(formatTime(null)).toBe("—");
    const times = Object.fromEntries(DATE_TIME_FORMATS.filter((f) => f !== "default").map((f) => [f, formatTime(D, ZONE, f)]));
    expect(times).toEqual({
      "MMM dd, yyyy hh:mm a": "11:38 AM",
      "EEE, dd MMM yyyy HH:mm:ss": "11:38:01",
      "yy-MM-dd HH:mm:ss": "11:38:01",
      "HH:mm:ss, yyyy.MM.dd": "11:38:01",
      "HH:mm:ss, yyyy.MMM.dd": "11:38:01",
      "EEE, MMM dd HH:mm:ss z yyyy": expect.stringMatching(/^11:38:01 \S+$/),
      "MM-dd-yyyy HH:mm:ss": "11:38:01",
      "dd-MM-yyyy HH:mm:ss": "11:38:01",
      "yyyy-MM-dd HH:mm:ss": "11:38:01",
      "dd/MM/yyyy HH:mm": "11:38",
      "MM/dd/yyyy hh:mm a": "11:38 AM",
    });
    for (const p of Object.values(TIME_ONLY_FORMATS)) expect(toLuxonFormat(p).ok, p).toBe(true);
  });

  it("keeps the organisation's format outside a page (the worker, mails): a person's own is per page", () => {
    setDateTimeFormat("dd-MM-yyyy HH:mm:ss");
    setPersonalDateTimeFormat("yyyy-MM-dd HH:mm:ss");
    expect(formatDateTime(D, ZONE)).toBe("25-10-2026 11:38:01");
  });
});
