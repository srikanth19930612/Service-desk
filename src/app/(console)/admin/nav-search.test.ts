import { describe, expect, it } from "vitest";
import { ADMIN_SECTIONS, searchSetup } from "./nav";

const labels = (q: string) => searchSetup(ADMIN_SECTIONS, q).flatMap((g) => g.links.map((l) => l.label));

describe("searchSetup", () => {
  it("finds a page by its initials before matches inside a word", () => {
    expect(labels("sla")).toContain("Service level agreements");
    expect(labels("sla")).not.toContain("Survey translations");
  });

  it("finds a page by the start of each word typed", () => {
    expect(labels("serv lev")).toEqual(["Service level agreements"]);
    expect(labels("notification")).toContain("Notification rules");
  });

  it("falls back to matches inside a word when nothing else matches", () => {
    expect(labels("box")).toContain("Mailbox");
  });

  it("keeps every page of a group whose title matches", () => {
    expect(labels("automation")).toContain("Technician auto-assign");
  });

  it("shows everything for an empty search", () => {
    expect(searchSetup(ADMIN_SECTIONS, "  ")).toBe(ADMIN_SECTIONS);
  });
});