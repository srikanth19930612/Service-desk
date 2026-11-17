import { describe, expect, it } from "vitest";
import { DEFAULT_COLUMNS, listQuery, normaliseViewQuery, parseColumns } from "./list-columns";
import { parseListParams } from "./queries";

describe("request list columns and view queries", () => {
  it("keeps known columns in the fixed order and falls back to the defaults", () => {
    expect(parseColumns(["site", "requester", "bogus"])).toEqual(["requester", "site"]);
    expect(parseColumns("bogus")).toEqual(DEFAULT_COLUMNS);
    expect(parseColumns(undefined)).toEqual(DEFAULT_COLUMNS);
  });

  it("writes columns only when they differ from the defaults", () => {
    const p = parseListParams({ view: "mine", q: "vpn" });
    expect(listQuery(p)).toBe("?view=mine&q=vpn");
    expect(listQuery(p, { page: 3 }, ["status", "site"])).toBe("?view=mine&q=vpn&page=3&col=status&col=site");
  });

  it("normalises a saved view through the list parser", () => {
    expect(normaliseViewQuery("?view=nonsense&q=printer&page=4&evil=1&col=site&col=x")).toEqual({ params: "q=printer", columns: ["site"] });
    // An older sort is read as its column and way (Phase 213), and stored that way.
    expect(normaliseViewQuery("view=overdue&sort=oldest")).toEqual({ params: "view=overdue&sort=created&dir=asc", columns: [] });
    expect(normaliseViewQuery("sort=technician&dir=asc")).toEqual({ params: "sort=technician&dir=asc", columns: [] });
    expect(normaliseViewQuery("sort=newest&dir=asc")).toEqual({ params: "", columns: [] });
    // A saved board opens as a board.
    expect(normaliseViewQuery("view=mine&layout=board&page=3")).toEqual({ params: "view=mine&layout=board", columns: [] });
  });
});
