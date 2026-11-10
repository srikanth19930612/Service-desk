import { afterEach, describe, expect, it } from "vitest";
import { DATE_TIME_FORMATS, setDateTimeFormat, setPersonalDateTimeFormat } from "./date-format";
import { toLuxonFormat } from "./reports/format";
import { dateTimeFormatExample, formatDateTime } from "./time";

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

  it("keeps the organisation's format outside a page (the worker, mails): a person's own is per page", () => {
    setDateTimeFormat("dd-MM-yyyy HH:mm:ss");
    setPersonalDateTimeFormat("yyyy-MM-dd HH:mm:ss");
    expect(formatDateTime(D, ZONE)).toBe("25-10-2026 11:38:01");
  });
});
