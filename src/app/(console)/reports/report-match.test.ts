import { describe, expect, it } from "vitest";
import { matchReports, type ReportGroup } from "./report-match";

const groups: ReportGroup[] = [
  { name: "Requests", items: [{ href: "/a", name: "Open requests by technician", about: "Who has what." }, { href: "/b", name: "Overdue requests", about: "Past their due date." }] },
  { name: "Assets", items: [{ href: "/c", name: "Assets by type", about: "How many of each." }] },
];

describe("matchReports", () => {
  it("shows everything for nothing typed", () => expect(matchReports(groups, "  ")).toBe(groups));
  it("needs every word, in any order, in the name, the description or the folder", () => {
    expect(matchReports(groups, "TECHNICIAN open").flatMap((g) => g.items.map((i) => i.href))).toEqual(["/a"]);
    expect(matchReports(groups, "due requests").flatMap((g) => g.items.map((i) => i.href))).toEqual(["/b"]);
  });
  it("leaves out a folder without a match", () => expect(matchReports(groups, "assets").map((g) => g.name)).toEqual(["Assets"]));
  it("finds nothing for a word that is nowhere", () => expect(matchReports(groups, "zebra")).toEqual([]));
});
