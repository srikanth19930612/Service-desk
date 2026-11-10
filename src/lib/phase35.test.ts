import { describe, expect, it } from "vitest";
import { assetAge } from "./assets/record-actions";
import { kindForLicenseType } from "./assets/software";
import { expandMaintenanceText } from "./maintenance/service";

describe("maintenance variables", () => {
  it("fills date variables in the schedule's time zone", () => {
    // 20:00 UTC on 19 October is already the 20th in India.
    const at = new Date("2026-10-19T20:00:00Z");
    expect(expandMaintenanceText("Backup check $date ($day) - $schedule", at, "Asia/Kolkata", "Nightly")).toBe("Backup check 2026-10-20 (Tuesday) - Nightly");
    expect(expandMaintenanceText("$month $year at $time", at, "UTC", "x")).toBe("October 2026 at 20:00");
  });
  it("leaves unknown words alone", () => {
    expect(expandMaintenanceText("Cost $dollars and $date2", new Date("2026-01-01T00:00:00Z"), "UTC", "x")).toBe("Cost $dollars and $date2");
  });
});

describe("asset age", () => {
  const now = new Date("2026-10-19T12:00:00Z");
  it("counts years and months", () => {
    expect(assetAge(new Date("2024-07-01T00:00:00Z"), now)).toBe("2 years 3 months");
    expect(assetAge(new Date("2025-10-19T00:00:00Z"), now)).toBe("1 year");
  });
  it("counts days under a month", () => {
    expect(assetAge(new Date("2026-10-09T12:00:00Z"), now)).toBe("10 days");
    expect(assetAge(new Date("2026-10-18T12:00:00Z"), now)).toBe("1 day");
  });
});

describe("licence type counting", () => {
  it("follows the installations allowed", () => {
    expect(kindForLicenseType({ installations: "UNLIMITED", isPerpetual: true })).toBe("SITE");
    expect(kindForLicenseType({ installations: "VOLUME", isPerpetual: false })).toBe("VOLUME");
    expect(kindForLicenseType({ installations: "SINGLE", isPerpetual: false })).toBe("PER_SEAT");
    expect(kindForLicenseType({ installations: "OEM", isPerpetual: false })).toBe("PER_SEAT");
  });
});
