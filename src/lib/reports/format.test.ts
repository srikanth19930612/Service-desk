import { describe, expect, it } from "vitest";
import { cellText, columnKind, formatReportDate, toLuxonFormat } from "./format";

const ZONE = "Asia/Kolkata";
// Tuesday 7 July 2026, 15:05:09 in India.
const D = new Date("2026-07-07T09:35:09Z");

describe("report date formats", () => {
  it("read the reference's symbols, rewriting day names, AM/PM and zones for luxon", () => {
    expect(toLuxonFormat("MM-dd-yyyy HH:mm")).toEqual({ ok: true, format: "MM-dd-yyyy HH:mm" });
    expect(toLuxonFormat("E EE EEE EEEE")).toEqual({ ok: true, format: "EEE EEE EEE EEEE" });
    expect(toLuxonFormat("hh:mm aa z zzzz")).toEqual({ ok: true, format: "hh:mm a ZZZZ ZZZZZ" });
    expect(toLuxonFormat("dd MMM yyyy 'at' H.mm")).toEqual({ ok: true, format: "dd MMM yyyy 'at' H.mm" });
    expect(formatReportDate(D, "MM-dd-yyyy HH:mm", ZONE)).toBe("07-07-2026 15:05");
    expect(formatReportDate(D, "EEE, d MMMM yy 'at' h:mm:ss a", ZONE)).toBe("Tue, 7 July 26 at 3:05:09 PM");
    expect(formatReportDate(D, "MMM d", ZONE)).toBe("Jul 7");
  });

  it("refuse letters that are not symbols, and unclosed quotes", () => {
    for (const bad of ["YYYY-MM-dd", "dd/MM/yyyy SSS", "D", "yyy", "dd 'of MMM", "u", "kk:mm", "ddd", ""]) {
      expect(toLuxonFormat(bad).ok, bad).toBe(false);
    }
    expect(toLuxonFormat("dd at MM")).toEqual({ ok: false, error: '"t" is not a date format symbol. Put words in single quotes.' });
  });
});

describe("report cells", () => {
  const look = { dateFormat: "dd/MM/yyyy", groupDateFormat: "dd/MM", emptyValue: "Not Assigned", zone: ZONE };

  it("show dates in the format and empty values as set", () => {
    expect(cellText(D, look)).toBe("07/07/2026");
    expect(cellText(null, look)).toBe("Not Assigned");
    expect(cellText("", look)).toBe("Not Assigned");
    expect(cellText(null, { ...look, emptyValue: "" })).toBe("—");
    expect(cellText(12345, look)).toBe("12,345");
    expect(cellText("Printer", look)).toBe("Printer");
  });

  it("size columns by their first value, long text where the column says", () => {
    expect(columnKind(true, ["x"])).toBe("largeText");
    expect(columnKind(false, [null, D])).toBe("date");
    expect(columnKind(undefined, [null, "", 3])).toBe("number");
    expect(columnKind(undefined, [null])).toBe("smallText");
  });
});
