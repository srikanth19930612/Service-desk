// Phase 407: the CMDB list's address and filters: sub-types, views, owner, order and columns. The
// dashboard's own reading of it (Phase 373) must not move.
import { describe, expect, it } from "vitest";
import { chosenColumns, columnsOf, LIST_COLUMN_SETS } from "@/lib/list-columns";
import { PAGE_SIZES, pageSizeOf } from "@/lib/list-table";
import { CI_SORTS, CI_VIEWS, ciFilterWhere, ciOrderBy, ciOwnerOf, ciSiteOf, ciViewOf, clampText, CMDB_PAGE_SIZE, cmdbHref, cmdbListHref, hasSubTypes, rolledUpCounts } from "./list-filter";

describe("the filter the dashboard's links share", () => {
  it("is unchanged for a type, a state and a site: the type is exact", () => {
    expect(ciFilterWhere({ type: "", state: "", site: "" })).toEqual([]);
    expect(ciFilterWhere({ type: "t1", state: "active", site: "s1" })).toEqual([{ ciTypeId: "t1" }, { state: { type: "ACTIVE" } }, { siteId: "s1" }]);
    expect(ciFilterWhere({ type: "t1", state: "eol", site: "none" })).toEqual([{ ciTypeId: "t1" }, { state: { type: "END_OF_LIFE" } }, { siteId: null }]);
    expect(ciFilterWhere({ type: "", state: "st9", site: "" })).toEqual([{ stateId: "st9" }]);
  });

  it("keeps its links as they were", () => {
    expect(cmdbListHref({})).toBe("/cmdb");
    expect(cmdbListHref({ site: "s1" })).toBe("/cmdb?site=s1");
    expect(cmdbListHref({ type: "t1", state: "active", site: "s1" })).toBe("/cmdb?type=t1&state=active&site=s1");
    // The new values are the list's own: a dashboard link never carries them.
    expect(cmdbListHref({ type: "t1", typeIds: ["t1", "t2"], owner: "u1", mine: "u1", unlinked: true })).toBe("/cmdb?type=t1");
  });
});

describe("what the list adds to the filter", () => {
  it("takes the open type with the types under it in place of the exact type", () => {
    expect(ciFilterWhere({ type: "t1", state: "", site: "", typeIds: ["t1", "t2", "t3"] })).toEqual([{ ciTypeId: { in: ["t1", "t2", "t3"] } }]);
    // No sub-types asked for (or none worked out): exact, as before.
    expect(ciFilterWhere({ type: "t1", state: "", site: "", typeIds: [] })).toEqual([{ ciTypeId: "t1" }]);
    expect(ciFilterWhere({ type: "t1", state: "", site: "", typeIds: undefined })).toEqual([{ ciTypeId: "t1" }]);
  });

  it("narrows to an owner, to nobody's, to the viewer's own and to CIs that stand for no asset", () => {
    expect(ciFilterWhere({ type: "", state: "", site: "", owner: "u1" })).toEqual([{ ownerId: "u1" }]);
    expect(ciFilterWhere({ type: "", state: "", site: "", owner: "none" })).toEqual([{ ownerId: null }]);
    expect(ciFilterWhere({ type: "", state: "", site: "", mine: "me" })).toEqual([{ OR: [{ ownerId: "me" }, { managedById: "me" }] }]);
    expect(ciFilterWhere({ type: "", state: "", site: "", unlinked: true })).toEqual([{ assetId: null }]);
    expect(ciFilterWhere({ type: "", state: "", site: "", owner: "", mine: undefined, unlinked: false })).toEqual([]);
  });

  it("reads an owner and a view from the address, and nothing that is neither", () => {
    expect(ciOwnerOf("cku1abc")).toBe("cku1abc");
    expect(ciOwnerOf("none")).toBe("none");
    for (const bad of ["a b", "x'; --", "", ["u1"], undefined, 3, "x".repeat(41)]) expect(ciOwnerOf(bad)).toBe("");
    expect(ciSiteOf("none")).toBe("none");
    expect(ciViewOf("mine")).toBe("mine");
    expect(ciViewOf("unlinked")).toBe("unlinked");
    for (const bad of ["all", "active", "eol", "toString", "constructor", "", ["mine"], undefined]) expect(ciViewOf(bad)).toBe("");
    expect(Object.values(CI_VIEWS)).toEqual(["My CIs", "Not linked to an asset"]);
  });
});

describe("the list's address", () => {
  it("is /cmdb when there is nothing to say: no default is written", () => {
    expect(cmdbHref({})).toBe("/cmdb");
    expect(cmdbHref({ type: "", sub: false, view: "", state: "", site: "", owner: "", q: "", sort: null, dir: null, size: CMDB_PAGE_SIZE, page: 1 })).toBe("/cmdb");
    // A direction without a column, and sub-types without a type, mean nothing.
    expect(cmdbHref({ dir: "desc", sub: true })).toBe("/cmdb");
  });

  it("keeps the values in one order, the site as the dashboard writes it", () => {
    expect(cmdbHref({ site: "s1" })).toBe("/cmdb?site=s1");
    expect(cmdbHref({ type: "t1", sub: true })).toBe("/cmdb?type=t1&sub=1");
    expect(cmdbHref({ type: "t1", sub: false, state: "active", site: "s1" })).toBe(cmdbListHref({ type: "t1", state: "active", site: "s1" }));
    expect(cmdbHref({ q: "mail relay", page: 3, size: 100, dir: "desc", sort: "updated", owner: "none", site: "s1", state: "eol", view: "mine", sub: true, type: "t1" })).toBe(
      "/cmdb?type=t1&sub=1&view=mine&state=eol&site=s1&owner=none&q=mail+relay&sort=updated&dir=desc&size=100&page=3",
    );
  });

  it("shows 50 rows a page unless another of the list sizes is asked for", () => {
    expect(CMDB_PAGE_SIZE).toBe(50);
    expect(PAGE_SIZES).toContain(CMDB_PAGE_SIZE);
    expect(pageSizeOf(undefined, CMDB_PAGE_SIZE)).toBe(50);
    expect(pageSizeOf("7", CMDB_PAGE_SIZE)).toBe(50);
    expect(pageSizeOf("100", CMDB_PAGE_SIZE)).toBe(100);
  });
});

describe("the order of the list", () => {
  it("is by name when no column is picked, whatever direction is given", () => {
    expect(ciOrderBy(null, "asc")).toEqual([{ name: "asc" }, { id: "asc" }]);
    expect(ciOrderBy(null, "desc")).toEqual([{ name: "asc" }, { id: "asc" }]);
  });

  it("is the picked column, then the name and the id so ties keep their place", () => {
    expect(ciOrderBy("name", "desc")).toEqual([{ name: "desc" }, { id: "asc" }]);
    expect(ciOrderBy("type", "asc")).toEqual([{ ciType: { name: "asc" } }, { name: "asc" }, { id: "asc" }]);
    expect(ciOrderBy("owner", "desc")).toEqual([{ owner: { name: "desc" } }, { name: "asc" }, { id: "asc" }]);
    expect(ciOrderBy("updated", "desc")).toEqual([{ updatedAt: "desc" }, { name: "asc" }, { id: "asc" }]);
    expect(Object.keys(CI_SORTS)).toEqual(["name", "type", "state", "owner", "site", "created", "updated"]);
  });
});

describe("a type's row in the tree", () => {
  // Infrastructure > Server > Blade; Service (alone); Old (inactive in the page's terms, still a type) under Server.
  const types = [
    { id: "infra", parentId: null },
    { id: "server", parentId: "infra" },
    { id: "blade", parentId: "server" },
    { id: "old", parentId: "server" },
    { id: "service", parentId: null },
  ];
  const own = new Map([
    ["infra", 1],
    ["server", 2],
    ["blade", 4],
    ["old", 8],
  ]);

  it("counts its own CIs and those of every type under it, three levels down", () => {
    const rolled = rolledUpCounts(types, own);
    expect(rolled.get("infra")).toBe(15);
    expect(rolled.get("server")).toBe(14);
    expect(rolled.get("blade")).toBe(4);
    expect(rolled.get("service")).toBe(0);
  });

  it("counts no CI twice when the parents loop, and ignores a type that is its own parent", () => {
    const loop = [
      { id: "a", parentId: "b" },
      { id: "b", parentId: "a" },
      { id: "c", parentId: "c" },
    ];
    const rolled = rolledUpCounts(
      loop,
      new Map([
        ["a", 1],
        ["b", 2],
        ["c", 5],
      ]),
    );
    expect(rolled.get("a")).toBe(3);
    expect(rolled.get("b")).toBe(3);
    expect(rolled.get("c")).toBe(5);
    expect(hasSubTypes(loop, "c")).toBe(false);
  });

  it("knows which types have types under them", () => {
    expect(hasSubTypes(types, "infra")).toBe(true);
    expect(hasSubTypes(types, "server")).toBe(true);
    expect(hasSubTypes(types, "blade")).toBe(false);
    expect(hasSubTypes(types, "service")).toBe(false);
    expect(hasSubTypes(types, "gone")).toBe(false);
  });
});

describe("the list's columns", () => {
  it("are, by default, the five it showed before it had a chooser", () => {
    expect(chosenColumns("cmdb", null).map((c) => c.key)).toEqual(["type", "state", "asset", "owner", "relationships"]);
    expect(LIST_COLUMN_SETS.cmdb.path).toBe("/cmdb");
  });

  it("offer the description, the manager, the site and the two dates as well", () => {
    expect(columnsOf("cmdb").map((c) => c.label)).toEqual(["CI type", "State", "Asset", "Owner", "Relationships", "Description", "Managed by", "Site", "Created", "Updated"]);
    expect(chosenColumns("cmdb", { cmdb: ["description", "type", "nonsense"] }).map((c) => c.key)).toEqual(["description", "type"]);
  });

  it("cut a long description for its cell and flatten its line breaks", () => {
    expect(clampText(null)).toBe("");
    expect(clampText("  Mail\n\nrelay  ")).toBe("Mail relay");
    const long = clampText("x".repeat(10_000));
    expect(long).toHaveLength(160);
    expect(long.endsWith("…")).toBe(true);
    expect(clampText("short", 160)).toBe("short");
  });
});
