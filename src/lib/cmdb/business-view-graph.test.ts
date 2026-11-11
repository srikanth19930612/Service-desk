import { describe, expect, it } from "vitest";
import { boxExit, layoutGraph, mergeLayout, NODE_H, NODE_W, readPositions, visibleGraph, type ViewEdge } from "./business-view-graph";

const e = (id: string, fromId: string, toId: string): ViewEdge => ({ id, fromId, toId, label: "Hosts", inverse: "Runs on" });

// base -> a, base -> b, a -> c, c -> d; x is related to d only.
const EDGES = [e("1", "base", "a"), e("2", "base", "b"), e("3", "a", "c"), e("4", "c", "d"), e("5", "x", "d")];
const edgesOf = (id: string) => EDGES.filter((r) => r.fromId === id || r.toId === id);

describe("business view graph", () => {
  it("shows the base CI and the CIs related to expanded ones, in the order reached", () => {
    expect(visibleGraph("base", [], edgesOf).nodes).toEqual(["base"]);
    const g = visibleGraph("base", ["base", "a"], edgesOf);
    expect(g.nodes).toEqual(["base", "a", "b", "c"]);
    expect(g.edges.map((x) => x.id).sort()).toEqual(["1", "2", "3"]);
    expect(g.parent.get("c")).toBe("a");
    expect(g.depth.get("c")).toBe(2);
  });

  it("follows relationships in either direction and skips expanded CIs nothing leads to", () => {
    // d is expanded but hidden while c is collapsed; x appears once d is reached.
    expect(visibleGraph("base", ["base", "d"], edgesOf).nodes).toEqual(["base", "a", "b"]);
    expect(visibleGraph("base", ["base", "a", "c", "d"], edgesOf).nodes).toEqual(["base", "a", "b", "c", "d", "x"]);
  });

  it("draws a relationship between two shown CIs once, and stops at the cap", () => {
    const loop = [e("1", "base", "a"), e("2", "a", "base")];
    const g = visibleGraph("base", ["base", "a"], (id) => loop.filter((r) => r.fromId === id || r.toId === id));
    expect(g.nodes).toEqual(["base", "a"]);
    expect(g.edges.map((x) => x.id)).toEqual(["1", "2"]);
    const capped = visibleGraph("base", ["base", "a"], edgesOf, 2);
    expect(capped.nodes).toEqual(["base", "a"]);
    expect(capped.capped).toBe(true);
    // A relationship to a CI left out by the cap is not drawn.
    expect(capped.edges.map((x) => x.id)).toEqual(["1"]);
  });

  it("lays trees out by depth, each parent centred on its children", () => {
    const g = visibleGraph("base", ["base", "a"], edgesOf);
    const lr = layoutGraph(g, "LEFT_RIGHT");
    expect(lr.get("base")!.x).toBe(0);
    expect(lr.get("a")!.x).toBeGreaterThan(lr.get("base")!.x);
    expect(lr.get("c")!.x).toBeGreaterThan(lr.get("a")!.x);
    expect(lr.get("base")!.y).toBe((lr.get("c")!.y + lr.get("b")!.y) / 2);
    const td = layoutGraph(g, "TOP_DOWN");
    expect(td.get("a")!.y).toBeGreaterThan(td.get("base")!.y);
    expect(td.get("c")!.y).toBeGreaterThan(td.get("a")!.y);
    // No two boxes overlap.
    for (const pos of [lr, td]) {
      const pts = [...pos.values()];
      for (let i = 0; i < pts.length; i++)
        for (let j = i + 1; j < pts.length; j++) expect(Math.abs(pts[i].x - pts[j].x) >= NODE_W || Math.abs(pts[i].y - pts[j].y) >= NODE_H).toBe(true);
    }
  });

  it("keeps placed CIs in the free layout and opens new ones beside the CI they came from", () => {
    const g = visibleGraph("base", ["base", "a"], edgesOf);
    const fan = layoutGraph(g, "FREE");
    expect(fan.get("base")).toEqual({ x: 0, y: 0 });
    const moved = layoutGraph(g, "FREE", { a: { x: 1000, y: 1000 } });
    expect(moved.get("a")).toEqual({ x: 1000, y: 1000 });
    // c keeps its offset from a.
    expect(moved.get("c")!.x - 1000).toBe(fan.get("c")!.x - fan.get("a")!.x);
    expect(moved.get("c")!.y - 1000).toBe(fan.get("c")!.y - fan.get("a")!.y);
    // The tree layouts ignore saved places.
    expect(layoutGraph(g, "LEFT_RIGHT", { a: { x: 1000, y: 1000 } }).get("a")).not.toEqual({ x: 1000, y: 1000 });
  });

  it("ends lines at the edge of the boxes", () => {
    expect(boxExit({ x: 0, y: 0 }, { x: 500, y: 0 })).toEqual({ x: NODE_W / 2, y: 0 });
    expect(boxExit({ x: 0, y: 0 }, { x: 0, y: -300 })).toEqual({ x: 0, y: -NODE_H / 2 });
    expect(boxExit({ x: 5, y: 5 }, { x: 5, y: 5 })).toEqual({ x: 5, y: 5 });
  });

  it("saves only what the saver was shown and keeps the rest", () => {
    const saved = { expanded: ["base", "hidden", "a"], positions: { hidden: { x: 1, y: 1 }, a: { x: 2, y: 2 } } };
    const posted = { expanded: ["base", "b", "notShown"], positions: { b: { x: 3, y: 3 }, notShown: { x: 9, y: 9 } } };
    expect(mergeLayout(saved, posted, ["base", "a", "b"])).toEqual({
      expanded: ["base", "b", "hidden"],
      positions: { hidden: { x: 1, y: 1 }, b: { x: 3, y: 3 } },
    });
  });

  it("reads stored positions defensively", () => {
    expect(readPositions({ a: { x: 1.4, y: -2.6 }, b: { x: "1", y: 2 }, c: null, d: { x: Infinity, y: 0 }, e: { x: 1e9, y: 0 } })).toEqual({
      a: { x: 1, y: -3 },
      e: { x: 100000, y: 0 },
    });
    expect(readPositions(null)).toEqual({});
    expect(readPositions([1, 2])).toEqual({});
  });
});
