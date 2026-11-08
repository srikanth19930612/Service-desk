import { describe, expect, it } from "vitest";
import { arrangeColumns, boardPrefsOf, setHidden, togglePin, withBoardPrefs, type BoardPrefs } from "./board-columns";

const cols = ["a", "b", "c", "d"].map((key) => ({ key }));
const shape = (prefs: Partial<BoardPrefs>) => arrangeColumns(cols, { order: [], pinned: [], hidden: [], ...prefs }).map((c) => `${c.key}${c.pinned ? "*" : ""}`);

describe("board column arrangement", () => {
  it("keeps the standard columns when nothing is arranged", () => {
    expect(shape({})).toEqual(["a", "b", "c", "d"]);
  });

  it("puts the pinned first in the order pinned, the rest in the saved order, unnamed ones after", () => {
    expect(shape({ order: ["c", "a"] })).toEqual(["c", "a", "b", "d"]);
    expect(shape({ order: ["c", "a"], pinned: ["d", "a"] })).toEqual(["d*", "a*", "c", "b"]);
  });

  it("leaves removed columns out", () => {
    expect(shape({ hidden: ["b"] })).toEqual(["a", "c", "d"]);
  });

  it("pins after those already pinned and unpins", () => {
    const p: BoardPrefs = { order: [], pinned: ["c"], hidden: [] };
    expect(togglePin(p, "a").pinned).toEqual(["c", "a"]);
    expect(togglePin(p, "c").pinned).toEqual([]);
  });

  it("unpins a removed column, and brings it back at the end of a saved order or in its own place", () => {
    const removed = setHidden({ order: ["c", "b", "a"], pinned: ["b"], hidden: [] }, "b", true);
    expect(removed).toEqual({ order: ["c", "b", "a"], pinned: [], hidden: ["b"] });
    expect(setHidden(removed, "b", false)).toEqual({ order: ["c", "a", "b"], pinned: [], hidden: [] });
    expect(setHidden({ order: [], pinned: [], hidden: ["b"] }, "b", false)).toEqual({ order: [], pinned: [], hidden: [] });
  });
});

describe("stored arrangement", () => {
  it("reads each grouping on its own, and only owner columns as removed", () => {
    const saved = { status: { order: ["open"], pinned: ["open", 3], hidden: ["closed"] }, owner: { hidden: ["u1"] }, nonsense: 1 };
    expect(boardPrefsOf(saved, "status")).toEqual({ order: ["open"], pinned: ["open"], hidden: [] });
    expect(boardPrefsOf(saved, "owner")).toEqual({ order: [], pinned: [], hidden: ["u1"] });
    expect(boardPrefsOf("x", "priority")).toEqual({ order: [], pinned: [], hidden: [] });
  });

  it("changes one grouping, keeps the others and forgets one on reset", () => {
    const saved = { status: { order: ["open"], pinned: [], hidden: [] }, owner: { order: [], pinned: ["u1"], hidden: [] } };
    expect(withBoardPrefs(saved, "priority", { order: ["p1", "p1"], pinned: [], hidden: ["p2"] })).toEqual({
      status: { order: ["open"], pinned: [], hidden: [] },
      owner: { order: [], pinned: ["u1"], hidden: [] },
      priority: { order: ["p1"], pinned: [], hidden: [] },
    });
    expect(withBoardPrefs(saved, "status", null)).toEqual({ owner: { order: [], pinned: ["u1"], hidden: [] } });
  });
});
