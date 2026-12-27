// Phase 507: the day and the time as the person has them, in file names and exports, and a list in a subject.
import { describe, expect, it } from "vitest";
import { csvCell, csvMoment } from "./csv-out";
import { subjectLine } from "./requests/notification-events";
import { todayIso } from "./time";

describe("the day and the time of the person", () => {
  // 1:40 am on 27 December in India is still the 26th on the server's clock.
  const at = new Date("2026-12-26T20:10:00Z");

  it("names the day it is there", () => {
    expect([todayIso("Asia/Kolkata", at), todayIso("UTC", at), todayIso("America/New_York", at)]).toEqual(["2026-12-27", "2026-12-26", "2026-12-26"]);
  });

  it("writes a moment as spreadsheets read a date and time", () => {
    expect([csvMoment(at, "Asia/Kolkata"), csvMoment(at, "UTC"), csvMoment(null, "UTC"), csvMoment(undefined, "UTC")]).toEqual(["2026-12-27 01:40", "2026-12-26 20:10", "", ""]);
    expect(csvCell(csvMoment(at, "Asia/Kolkata"))).toBe("2026-12-27 01:40");
  });
});

describe("a subject", () => {
  it("is one line: a list with one thing per line gets commas", () => {
    expect(subjectLine("Assigned to you: AST-2 Laptop\nAST-24  Memory\r\n AST-30 Screen \n")).toBe("Assigned to you: AST-2 Laptop, AST-24 Memory, AST-30 Screen");
    expect(subjectLine("  Printer   on floor 3 ")).toBe("Printer on floor 3");
  });
});