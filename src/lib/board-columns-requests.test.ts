import { describe, expect, it } from "vitest";
import { arrangeColumns, boardPrefsOf, requestBoardPrefsOf, savedArrangement, withBoardPrefs, withRequestBoardPrefs, type BoardPrefs } from "./board-columns";

const NONE: BoardPrefs = { order: [], pinned: [], hidden: [] };

describe("the request board's stored arrangement (Phase 409)", () => {
  it("reads a grouping of the request board, never the Activities board's of the same name", () => {
    const saved = {
      status: { order: ["Open"], pinned: ["Open"], hidden: [] },
      requests: { status: { order: ["s2", "s1", "s2", 4], pinned: ["s1"], hidden: ["s3"] }, technician: { pinned: ["none"] }, nonsense: { order: ["x"] } },
    };
    expect(requestBoardPrefsOf(saved, "status")).toEqual({ order: ["s2", "s1"], pinned: ["s1"], hidden: [] });
    expect(requestBoardPrefsOf(saved, "technician")).toEqual({ order: [], pinned: ["none"], hidden: [] });
    expect(requestBoardPrefsOf(saved, "priority")).toEqual(NONE);
    // The Activities board reads its own, as before.
    expect(boardPrefsOf(saved, "status")).toEqual({ order: ["Open"], pinned: ["Open"], hidden: [] });
    // Anything else stored reads as no arrangement.
    for (const junk of [null, "x", 3, [], { requests: "x" }, { requests: [] }, { requests: { status: "x" } }]) expect(requestBoardPrefsOf(junk, "status")).toEqual(NONE);
  });

  it("changes one grouping of the request board and keeps everything else", () => {
    const saved = { owner: { order: [], pinned: ["u1"], hidden: ["u2"] }, requests: { priority: { order: ["p1"], pinned: [], hidden: [] } } };
    expect(withRequestBoardPrefs(saved, "status", { order: ["s2", "s1"], pinned: ["s2"], hidden: ["s1"] })).toEqual({
      owner: { order: [], pinned: ["u1"], hidden: ["u2"] },
      // The request board removes no column: nothing is stored as hidden.
      requests: { priority: { order: ["p1"], pinned: [], hidden: [] }, status: { order: ["s2", "s1"], pinned: ["s2"], hidden: [] } },
    });
    // Reset forgets that grouping only; the key goes with its last grouping.
    expect(withRequestBoardPrefs(saved, "priority", null)).toEqual({ owner: { order: [], pinned: ["u1"], hidden: ["u2"] } });
    expect(withRequestBoardPrefs(saved, "status", null)).toEqual(saved);
    // An empty arrangement is no arrangement.
    expect(withRequestBoardPrefs(saved, "priority", NONE)).toEqual({ owner: { order: [], pinned: ["u1"], hidden: ["u2"] } });
  });

  it("a change on the Activities board keeps the request board's arrangements", () => {
    const saved = { status: { order: ["Open"], pinned: [], hidden: [] }, requests: { group: { order: [], pinned: ["g1"], hidden: [] } } };
    expect(withBoardPrefs(saved, "priority", { order: ["High"], pinned: [], hidden: [] })).toEqual({
      status: { order: ["Open"], pinned: [], hidden: [] },
      priority: { order: ["High"], pinned: [], hidden: [] },
      requests: { group: { order: [], pinned: ["g1"], hidden: [] } },
    });
    expect(withBoardPrefs(saved, "status", null)).toEqual({ requests: { group: { order: [], pinned: ["g1"], hidden: [] } } });
    // Without request board arrangements nothing is added (what Phase 156 stored is unchanged).
    expect(withBoardPrefs({ status: { order: ["Open"], pinned: [], hidden: [] } }, "status", null)).toEqual({});
  });
});

describe("what Manage columns saves (Phase 409)", () => {
  it("takes the order and the pins of the columns the panel listed", () => {
    expect(savedArrangement(NONE, ["b", "a", "c"], ["c"])).toEqual({ order: ["b", "a", "c"], pinned: ["c"], hidden: [] });
    // A pin of a column the panel did not list is not taken.
    expect(savedArrangement(NONE, ["a"], ["zz"])).toEqual({ order: ["a"], pinned: [], hidden: [] });
  });

  it("keeps the place and the pin of a column the board did not show just then", () => {
    const current: BoardPrefs = { order: ["closed", "open", "hold"], pinned: ["closed", "open"], hidden: [] };
    // "closed" was empty, so the panel listed only the other two; "open" was unpinned, "hold" pinned.
    const next = savedArrangement(current, ["hold", "open"], ["hold"]);
    expect(next).toEqual({ order: ["hold", "open", "closed"], pinned: ["closed", "hold"], hidden: [] });
    // When "closed" is back it is still pinned, first.
    expect(arrangeColumns([{ key: "open" }, { key: "hold" }, { key: "closed" }], next).map((c) => `${c.key}${c.pinned ? "*" : ""}`)).toEqual(["closed*", "hold*", "open"]);
  });

  it("keeps the order pins were made in, and adds new ones after them", () => {
    const current: BoardPrefs = { order: [], pinned: ["b", "a"], hidden: [] };
    expect(savedArrangement(current, ["a", "b", "c"], ["c", "a", "b"]).pinned).toEqual(["b", "a", "c"]);
  });
});
