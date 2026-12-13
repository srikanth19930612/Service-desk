// Phase 366: when scheduled backups fall due, and which folders may hold them.
import { describe, expect, it } from "vitest";
import { allowedBackupRoots, allowedOffsiteAccounts, backupFolderError, latestSlot, longestGapDays, nextSlot, normaliseBackupFolder, offsiteErrors, type BackupSchedule } from "./schedule";

const IST = "Asia/Kolkata";
const daily = (over: Partial<BackupSchedule> = {}): BackupSchedule => ({ enabled: true, frequency: "daily", weekdays: [], time: "02:15", ...over });
const iso = (d: Date | null) => d?.toISOString() ?? null;

describe("latestSlot", () => {
  it("is today's time once it has passed, yesterday's before", () => {
    // 2026-12-11 03:00 IST = 21:30 UTC the day before.
    expect(iso(latestSlot(daily(), new Date("2026-12-10T21:30:00Z"), IST))).toBe("2026-12-10T20:45:00.000Z");
    // 01:00 IST on the 11th: the 10th's 02:15.
    expect(iso(latestSlot(daily(), new Date("2026-12-10T19:30:00Z"), IST))).toBe("2026-12-09T20:45:00.000Z");
  });

  it("counts the exact minute as passed", () => {
    expect(iso(latestSlot(daily(), new Date("2026-12-10T20:45:00Z"), IST))).toBe("2026-12-10T20:45:00.000Z");
  });

  it("follows the chosen weekdays", () => {
    // Monday and Thursday at 23:00 IST. Friday 2026-12-11 10:00 IST: Thursday the 10th.
    const s = daily({ frequency: "weekly", weekdays: [1, 4], time: "23:00" });
    expect(iso(latestSlot(s, new Date("2026-12-11T04:30:00Z"), IST))).toBe("2026-12-10T17:30:00.000Z");
    // Thursday 22:00 IST: Monday the 7th.
    expect(iso(latestSlot(s, new Date("2026-12-10T16:30:00Z"), IST))).toBe("2026-12-07T17:30:00.000Z");
  });

  it("finds a single weekday a week back", () => {
    const s = daily({ frequency: "weekly", weekdays: [5], time: "12:00" });
    // Friday 2026-12-11 11:00 IST: the Friday before.
    expect(iso(latestSlot(s, new Date("2026-12-11T05:30:00Z"), IST))).toBe("2026-12-04T06:30:00.000Z");
  });

  it("is nothing while off, without a day or with an unreadable time", () => {
    const now = new Date("2026-12-11T05:30:00Z");
    expect(latestSlot(daily({ enabled: false }), now, IST)).toBeNull();
    expect(latestSlot(daily({ frequency: "weekly", weekdays: [] }), now, IST)).toBeNull();
    expect(latestSlot(daily({ time: "24:00" }), now, IST)).toBeNull();
    expect(latestSlot(daily({ time: "2:15" }), now, IST)).toBeNull();
  });

  it("ignores times before the schedule was switched on or changed", () => {
    // Switched on at 10:00 IST on the 11th: the 02:15 that morning does not count.
    const s = daily({ since: "2026-12-11T04:30:00.000Z" });
    expect(latestSlot(s, new Date("2026-12-11T05:00:00Z"), IST)).toBeNull();
    // The next morning's does.
    expect(iso(latestSlot(s, new Date("2026-12-11T21:00:00Z"), IST))).toBe("2026-12-11T20:45:00.000Z");
  });

  it("reads the time in the desk's zone across a clock change", () => {
    // London: clocks go back on 2026-10-25. 02:15 local is 01:15 UTC before, 02:15 UTC after.
    const s = daily();
    expect(iso(latestSlot(s, new Date("2026-10-24T12:00:00Z"), "Europe/London"))).toBe("2026-10-24T01:15:00.000Z");
    expect(iso(latestSlot(s, new Date("2026-10-26T12:00:00Z"), "Europe/London"))).toBe("2026-10-26T02:15:00.000Z");
  });

  it("still runs on a day when the clock skips the chosen time", () => {
    // London springs forward on 2027-03-28: 01:00 to 02:00, so 01:30 does not exist that day.
    const slot = latestSlot(daily({ time: "01:30" }), new Date("2027-03-28T12:00:00Z"), "Europe/London");
    expect(slot).not.toBeNull();
    expect(slot!.toISOString().slice(0, 10)).toBe("2027-03-28");
  });
});

describe("nextSlot", () => {
  it("is the next time after now", () => {
    expect(iso(nextSlot(daily(), new Date("2026-12-10T19:30:00Z"), IST))).toBe("2026-12-10T20:45:00.000Z");
    expect(iso(nextSlot(daily(), new Date("2026-12-10T20:45:00Z"), IST))).toBe("2026-12-11T20:45:00.000Z");
  });

  it("follows the weekdays and is nothing while off", () => {
    const s = daily({ frequency: "weekly", weekdays: [1], time: "09:00" });
    // Friday the 11th: Monday the 14th, 09:00 IST.
    expect(iso(nextSlot(s, new Date("2026-12-11T05:30:00Z"), IST))).toBe("2026-12-14T03:30:00.000Z");
    expect(nextSlot({ ...s, enabled: false }, new Date(), IST)).toBeNull();
  });
});

describe("longestGapDays", () => {
  it("is 1 every day, 7 once a week, the widest stretch otherwise", () => {
    expect(longestGapDays(daily())).toBe(1);
    expect(longestGapDays(daily({ frequency: "weekly", weekdays: [3] }))).toBe(7);
    // Monday to Friday is 4 days, Friday to Monday 3.
    expect(longestGapDays(daily({ frequency: "weekly", weekdays: [1, 5] }))).toBe(4);
    expect(longestGapDays(daily({ frequency: "weekly", weekdays: [1, 3, 5] }))).toBe(3);
    expect(longestGapDays(daily({ frequency: "weekly", weekdays: [0, 1, 2, 3, 4, 5, 6] }))).toBe(1);
    expect(longestGapDays(daily({ enabled: false }))).toBeNull();
  });
});

describe("backup folders", () => {
  it("reads the allowed folders, leaving out unusable ones", () => {
    expect(allowedBackupRoots("/mnt/backups:/srv/sd/:relative:/:/a/../b: /data/bk ")).toEqual(["/mnt/backups", "/srv/sd", "/data/bk"]);
    expect(allowedBackupRoots(undefined)).toEqual([]);
    expect(allowedBackupRoots("")).toEqual([]);
  });

  it("always allows the installation's own folder", () => {
    expect(backupFolderError("", [])).toBeNull();
    expect(backupFolderError("  ", ["/mnt/backups"])).toBeNull();
  });

  it("allows a folder inside an allowed one", () => {
    const roots = ["/mnt/backups"];
    expect(backupFolderError("/mnt/backups", roots)).toBeNull();
    expect(backupFolderError("/mnt/backups/servicedesk/", roots)).toBeNull();
    expect(normaliseBackupFolder(" /mnt/backups/servicedesk/ ")).toBe("/mnt/backups/servicedesk");
  });

  it("refuses everything else", () => {
    const roots = ["/mnt/backups"];
    expect(backupFolderError("/mnt/backups2", roots)).toMatch(/inside one the server allows/);
    expect(backupFolderError("/home/sdadmin", roots)).toMatch(/inside one the server allows/);
    expect(backupFolderError("/mnt/backups/../etc", roots)).toMatch(/no \. or \.\. parts/);
    expect(backupFolderError("mnt/backups", roots)).toMatch(/starting with \//);
    expect(backupFolderError("/mnt/backups/a b", roots)).toMatch(/letters, digits/);
    expect(backupFolderError("/mnt/backups/$(rm -rf)", roots)).toMatch(/letters, digits/);
    expect(backupFolderError("/tmp/x", ["/tmp"])).toMatch(/temporary and system/);
    expect(backupFolderError("/etc/backups", ["/etc"])).toMatch(/temporary and system/);
    expect(backupFolderError("/mnt/backups", [])).toMatch(/only in the installation's own backups folder/);
  });
});

// Phase 382: where backups may be copied off the server.
describe("off-site destinations", () => {
  it("reads the accounts the server allows, leaving out what is not an account name", () => {
    expect(allowedOffsiteAccounts("sdbackups: other1 :Bad-Name:sdbackups::ab")).toEqual(["sdbackups", "other1"]);
    expect(allowedOffsiteAccounts(undefined)).toEqual([]);
    expect(allowedOffsiteAccounts("")).toEqual([]);
  });

  it("accepts an allowed account and a container name", () => {
    expect(offsiteErrors("sdbackups", "servicedesk-backups", ["sdbackups"])).toEqual({});
    expect(offsiteErrors("sdbackups", "abc", ["sdbackups"])).toEqual({});
  });

  it("refuses every account when the server allows none", () => {
    expect(offsiteErrors("sdbackups", "servicedesk-backups", []).offsiteAccount).toMatch(/allows no off-site copy yet/);
  });

  it("refuses names that are not names, and accounts the server does not list", () => {
    for (const bad of ["SD", "sd", "sd;rm", "sd backups", "a".repeat(25), "sd-backups"]) expect(offsiteErrors(bad, "servicedesk-backups", ["sdbackups"]).offsiteAccount).toMatch(/3 to 24 lowercase/);
    expect(offsiteErrors("elsewhere", "servicedesk-backups", ["sdbackups"]).offsiteAccount).toBe("Choose a storage account the server allows: sdbackups.");
    for (const bad of ["ab", "-backups", "backups-", "back--ups", "Backups", "back_ups", "b".repeat(64), "x;y"]) expect(offsiteErrors("sdbackups", bad, ["sdbackups"]).offsiteContainer).toMatch(/3 to 63 lowercase/);
  });
});
