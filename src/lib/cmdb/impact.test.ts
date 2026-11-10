import { describe, expect, it } from "vitest";
import { impactOf, type Edge } from "./impact";

// app runs on server; db runs on server; app depends on db; site depends on app.
const dep = (fromId: string, toId: string): Edge => ({ fromId, toId, impactsSource: true });

describe("CI impact", () => {
  it("follows dependencies upwards, nearest first, through a diamond only once", () => {
    const edges = [dep("app", "server"), dep("db", "server"), dep("app", "db"), dep("site", "app")];
    const { impacted, truncated } = impactOf("server", edges);
    expect(impacted.map((i) => [i.id, i.depth])).toEqual([
      ["app", 1],
      ["db", 1],
      ["site", 2],
    ]);
    expect(truncated).toBe(false);
    // Nothing depends on the website.
    expect(impactOf("site", edges).impacted).toEqual([]);
  });

  it("stops on cycles", () => {
    const edges = [dep("a", "b"), dep("b", "c"), dep("c", "a")];
    expect(impactOf("a", edges).impacted.map((i) => i.id)).toEqual(["c", "b"]);
  });

  it("uses the reverse direction for supply-style relationships", () => {
    const edges: Edge[] = [{ fromId: "power", toId: "rack", impactsSource: false }, dep("server", "rack")];
    expect(impactOf("power", edges).impacted.map((i) => i.id)).toEqual(["rack", "server"]);
    expect(impactOf("rack", edges).impacted.map((i) => i.id)).toEqual(["server"]);
  });

  it("caps depth and node count and says so", () => {
    const chain = Array.from({ length: 10 }, (_, i) => dep(`n${i + 1}`, `n${i}`));
    const deep = impactOf("n0", chain, 3);
    expect(deep.impacted.map((i) => i.id)).toEqual(["n1", "n2", "n3"]);
    expect(deep.truncated).toBe(true);
    const wide = impactOf("hub", Array.from({ length: 20 }, (_, i) => dep(`leaf${i}`, "hub")), 6, 5);
    expect(wide.impacted).toHaveLength(5);
    expect(wide.truncated).toBe(true);
  });
});
