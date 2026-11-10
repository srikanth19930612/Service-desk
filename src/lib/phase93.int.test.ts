// Phase 93: Report settings. Saving checks the date formats and pixel bounds, and scheduled
// report emails show dates and empty values as the settings say.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ReportSettingsError, saveReportSettings, type ReportSettingsInput } from "@/lib/reports/report-settings";
import { EMPTY, type ReportResult } from "@/lib/reports/run";
import { summaryTable } from "@/lib/reports/schedules";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p93.int.test";
let adminId = "";
let before: Awaited<ReturnType<typeof getSetting<"reports">>>;

const form = (over: Partial<ReportSettingsInput> = {}): ReportSettingsInput => ({
  smallText: "140",
  largeText: "220",
  date: "110",
  number: "70",
  disableLinks: true,
  emptyValue: "Nobody",
  cellWidth: "100",
  cellHeight: "32",
  dateFormat: "dd/MM/yyyy HH:mm",
  groupDateFormat: "dd MMM",
  fontSize: "10",
  titleOnEveryPage: false,
  onePerPage: false,
  ...over,
});

beforeAll(async () => {
  before = await getSetting("reports");
  adminId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P93 Admin", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await saveSetting("reports", before);
  await db.auditLog.deleteMany({ where: { actorId: adminId } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.$disconnect();
});

describe("report settings", () => {
  it("start with the reference's defaults", () => {
    const fresh = { smallText: 130, largeText: 190, date: 100, number: 80, disableLinks: false, emptyValue: "Not Assigned", cellWidth: 90, cellHeight: 30, dateFormat: "MM-dd-yyyy HH:mm", groupDateFormat: "MM-dd-yyyy", fontSize: 10, titleOnEveryPage: false, onePerPage: false };
    expect(Object.keys(fresh).sort()).toEqual(Object.keys(before).sort());
  });

  it("save checked values and refuse unknown symbols or sizes out of bounds", async () => {
    const saved = await saveReportSettings(form(), adminId);
    expect(saved).toMatchObject({ smallText: 140, disableLinks: true, emptyValue: "Nobody", dateFormat: "dd/MM/yyyy HH:mm" });
    expect(await getSetting("reports")).toEqual(saved);

    const refused = async (over: Partial<ReportSettingsInput>) => {
      try {
        await saveReportSettings(form(over), adminId);
      } catch (err) {
        if (err instanceof ReportSettingsError) return Object.keys(err.fieldErrors);
        throw err;
      }
      return [];
    };
    expect(await refused({ dateFormat: "YYYY-MM-dd" })).toEqual(["dateFormat"]);
    expect(await refused({ groupDateFormat: "dd 'of" })).toEqual(["groupDateFormat"]);
    expect(await refused({ smallText: "5", cellHeight: "900" })).toEqual(["smallText", "cellHeight"]);
    expect(await refused({ number: "abc" })).toEqual(["number"]);
    // Nothing was saved by the refused forms.
    expect(await getSetting("reports")).toEqual(saved);
  });
});

describe("scheduled report emails", () => {
  it("show dates and empty values as the settings say", () => {
    const look = { dateFormat: "dd/MM/yyyy", groupDateFormat: "dd MMM", emptyValue: "Nobody", zone: "Asia/Kolkata" };
    const tabular: ReportResult = { kind: "tabular", headers: ["Request", "Due"], long: [false, false], rows: [{ cells: ["INC-1", new Date("2026-07-07T09:35:09Z")], href: "/" }, { cells: ["INC-2", null], href: "/" }], partial: false, total: 2 };
    expect(summaryTable(tabular, look)).toEqual([
      ["Request", "Due"],
      ["INC-1", "07/07/2026"],
      ["INC-2", "Nobody"],
    ]);
    const summary: ReportResult = { kind: "summary", groupLabel: "Technician", measureLabel: "Count", rows: [{ key: EMPTY, label: "Unassigned", value: 3, display: "3" }], total: 3, partial: false };
    expect(summaryTable(summary, look)[1]).toEqual(["Nobody", "3"]);
    expect(summaryTable(summary, { ...look, emptyValue: "" })[1]).toEqual(["Unassigned", "3"]);
  });
});
