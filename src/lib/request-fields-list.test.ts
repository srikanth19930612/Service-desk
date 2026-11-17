// Phase 216: the request list's additional fields as columns (kept in the address, as its columns
// are) and as sorts.
import { describe, expect, it } from "vitest";
import { DEFAULT_COLUMNS, listQuery, normaliseViewQuery, parseColumns } from "./requests/list-columns";
import { parseListParams, requestOrderBy } from "./requests/queries";
import { isRequestFieldSort, requestSortOf } from "./requests/sort";

describe("the request list's field columns", () => {
  it("come after the list's own, in the order chosen, and only in the key form", () => {
    expect(parseColumns(["cf.tier", "site", "requester", "cf.region", "cf.Bad", "cf.", "cf.tier"])).toEqual(["requester", "site", "cf.tier", "cf.region"]);
    // Fields alone are a choice too: the list's own columns are then off.
    expect(parseColumns("cf.tier")).toEqual(["cf.tier"]);
    expect(parseColumns(undefined)).toEqual(DEFAULT_COLUMNS);
    expect(parseColumns(Array.from({ length: 30 }, (_, i) => `cf.f${i}`))).toHaveLength(20);
  });

  it("stay in the address and in a saved view", () => {
    const p = parseListParams({ view: "all" });
    expect(listQuery(p, {}, ["status", "cf.tier"])).toBe("?view=all&col=status&col=cf.tier");
    expect(normaliseViewQuery("view=all&col=status&col=cf.tier&col=cf.Bad")).toEqual({ params: "view=all", columns: ["status", "cf.tier"] });
  });
});

describe("the request list's field searches (Phase 222)", () => {
  it("are read from the address in the key form, trimmed, at most 20", () => {
    const p = parseListParams({ "cs_cf.tier": " gold ", "cs_cf.Bad": "x", "cs_cf.": "x", "cs_cf.empty": "  ", cs_subject: "vpn" });
    expect(p.csf).toEqual({ tier: "gold" });
    expect(p.cs).toEqual({ subject: "vpn" });
    const many = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`cs_cf.f${i}`, "x"]));
    expect(Object.keys(parseListParams(many).csf)).toHaveLength(20);
  });

  it("stay in the address and in a saved view", () => {
    const p = parseListParams({ view: "all", "cs_cf.tier": "gold" });
    expect(listQuery(p)).toBe("?view=all&cs_cf.tier=gold");
    expect(listQuery(p, { csf: {} })).toBe("?view=all");
    expect(normaliseViewQuery("view=all&cs_cf.tier=gold&page=3").params).toBe("view=all&cs_cf.tier=gold");
  });
});

describe("the request list's field sorts", () => {
  it("are read from the address in the key form, either way", () => {
    expect(requestSortOf("cf.tier", "asc")).toEqual({ sort: "cf.tier", dir: "asc" });
    for (const bad of ["cf.", "cf.Tier", "cf.a-b", "cf.x y"]) expect(requestSortOf(bad, "asc")).toEqual({ sort: null, dir: "desc" });
    expect(isRequestFieldSort("cf.seats")).toBe(true);
    expect(listQuery(parseListParams({ sort: "cf.seats", dir: "asc" }))).toBe("?sort=cf.seats&dir=asc");
  });

  it("have no database order: the list pages through ids, the board keeps newest first", () => {
    expect(requestOrderBy({ sort: "cf.seats", dir: "asc" })).toEqual([{ createdAt: "desc" }, { number: "desc" }]);
  });
});
