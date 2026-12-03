// Phase 276: a history value is read as a date only when it is a whole, valid date and time.
// Phase 332: a field holding a day reads as that day, whatever the viewer's zone.
import { describe, expect, it } from "vitest";
import { DAY_FIELDS, dayText, historyDate, historyDateText, isDayField } from "./history-values";

describe("historyDate", () => {
  it("reads the dates the history writes", () => {
    expect(historyDate("2031-01-01T10:30:00.000Z")?.toISOString()).toBe("2031-01-01T10:30:00.000Z");
    expect(historyDate("2031-01-01T10:30:00Z")?.toISOString()).toBe("2031-01-01T10:30:00.000Z");
    expect(historyDate("2031-01-01T10:30")).not.toBeNull();
  });

  it("leaves text that only begins like a date, invalid dates and empty values alone", () => {
    expect(historyDate("2026-11-20T10:00 call with vendor")).toBeNull();
    expect(historyDate("2026-12-01T&M hours")).toBeNull();
    expect(historyDate("2026-13-45T99:99:00Z")).toBeNull();
    expect(historyDate("Printer on floor 3")).toBeNull();
    expect(historyDate(null)).toBeNull();
    expect(historyDate("")).toBeNull();
  });
});

describe("day fields (Phase 332)", () => {
  const typed = "2027-01-14T00:00:00.000Z";

  it("names the fields that hold a day, record by record", () => {
    expect(isDayField("PurchaseOrder", "requiredBy")).toBe(true);
    expect(isDayField("PurchaseOrder", "expectedAt")).toBe(true);
    expect(isDayField("ProjectMilestone", "actualEnd")).toBe(true);
    expect(isDayField("Contract", "endDate")).toBe(true);
    expect(isDayField("Asset", "warrantyExpiry")).toBe(true);
    expect(isDayField("SoftwareLicense", "expiresAt")).toBe(true);
    expect(isDayField("Project", "projectedEnd")).toBe(true);
    // The same name on another record, a moment, and no record at all.
    expect(isDayField("Change", "startDate")).toBe(false);
    expect(isDayField("PurchaseOrder", "title")).toBe(false);
    expect(isDayField(undefined, "requiredBy")).toBe(false);
    expect(Object.keys(DAY_FIELDS).sort()).toEqual(["Asset", "Contract", "Project", "ProjectMilestone", "PurchaseOrder", "SoftwareLicense"]);
  });

  it("shows a day typed on a form as that day, with no time, west and east of UTC", () => {
    expect(historyDateText(typed, true, "America/New_York")).toBe("14 Jan 2027");
    expect(historyDateText(typed, true, "Asia/Kolkata")).toBe("14 Jan 2027");
    expect(historyDateText(typed, true, "Pacific/Auckland")).toBe("14 Jan 2027");
  });

  it("keeps the time of a day field that carries one (a milestone's actual end stamped by its close)", () => {
    const stamped = historyDateText("2027-01-14T15:45:00.000Z", true, "UTC");
    expect(stamped).toMatch(/^14 Jan 2027, .*3:45/);
  });

  it("shows a moment in another field with its time in the viewer's zone, as before", () => {
    expect(historyDateText(typed, false, "America/New_York")).toMatch(/^13 Jan 2027, .*7:00/);
    expect(historyDateText(typed, false, "Asia/Kolkata")).toMatch(/^14 Jan 2027, .*5:30/);
  });

  it("is not a date for text, an empty value or text that only begins like one", () => {
    expect(historyDateText("Monitors for the new hires", true)).toBeNull();
    expect(historyDateText("2026-11-20T10:00 call with vendor", true)).toBeNull();
    expect(historyDateText(null, true)).toBeNull();
  });

  it("writes a stored day on a record's page as that day", () => {
    expect(dayText(new Date(typed))).toBe("14 Jan 2027");
    expect(dayText(null)).toBe("—");
  });
});
