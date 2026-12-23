// Phase 406: a count's parts in order, and what a donut folds into "Other".
import { describe, expect, it } from "vitest";
import { countedParts, DONUT_COLOURS, foldParts, type Part } from "./parts";

const part = (key: string, value: number): Part => ({ key, label: key.toUpperCase(), value });

describe("the parts of a count (Phase 406)", () => {
  it("orders the parts by count, drops those that count nothing and names the records without one", () => {
    const names = new Map([
      ["a", "Network"],
      ["b", "Hardware"],
      ["c", "Access"],
      ["d", "Printers"],
    ]);
    const counts = [
      { id: "a", count: 2 },
      { id: null, count: 5 },
      { id: "b", count: 9 },
      { id: "c", count: 0 },
      { id: "d", count: 2 },
    ];
    expect(countedParts(counts, names, "Not set")).toEqual([
      { key: "b", label: "Hardware", value: 9 },
      { key: "none", label: "Not set", value: 5 },
      // Equal counts: by name.
      { key: "a", label: "Network", value: 2 },
      { key: "d", label: "Printers", value: 2 },
    ]);
  });

  it("keeps a count whose record has no name any more, and gives nothing for no counts", () => {
    expect(countedParts([{ id: "gone", count: 3 }], new Map(), "Not set")).toEqual([{ key: "gone", label: "Unknown", value: 3 }]);
    expect(countedParts([], new Map(), "Not set")).toEqual([]);
    expect(countedParts([{ id: null, count: 0 }], new Map(), "Not set")).toEqual([]);
  });
});

describe("a donut's parts (Phase 406)", () => {
  it("draws up to eight parts as given, folding none", () => {
    const rows = [part("low", 1), part("high", 7), part("none", 0)];
    expect(foldParts(rows)).toEqual({ shown: rows, folded: [] });
    const eight = Array.from({ length: DONUT_COLOURS }, (_, i) => part(`p${i}`, i));
    // In the order given, also when it is not by count.
    expect(foldParts(eight).shown.map((r) => r.key)).toEqual(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"]);
    expect(foldParts(eight).folded).toEqual([]);
    expect(foldParts([])).toEqual({ shown: [], folded: [] });
  });

  it("with more, keeps the seven largest and folds the rest into Other, which counts them all", () => {
    // In list order, as a widget may hand them over: the two largest come last.
    const rows = [part("a", 1), part("b", 2), part("c", 3), part("d", 4), part("e", 5), part("f", 6), part("g", 7), part("h", 0), part("i", 8), part("j", 9)];
    const { shown, folded } = foldParts(rows);
    expect(shown.map((r) => r.key)).toEqual(["j", "i", "g", "f", "e", "d", "c", "other"]);
    expect(shown).toHaveLength(DONUT_COLOURS);
    expect(shown.at(-1)).toEqual({ key: "other", label: "Other", value: 3 });
    // The parts under Other, largest first, without the one that counts nothing.
    expect(folded.map((r) => r.key)).toEqual(["b", "a"]);
    // Nothing is lost: what is drawn adds up to the whole, and Other to what it folds.
    const sum = (list: Part[]) => list.reduce((a, r) => a + r.value, 0);
    expect(sum(shown)).toBe(sum(rows));
    expect(sum(folded)).toBe(shown.at(-1)!.value);
    // No part under Other is larger than one with a slice of its own.
    expect(Math.max(...folded.map((r) => r.value))).toBeLessThanOrEqual(Math.min(...shown.slice(0, -1).map((r) => r.value)));
  });

  it("keeps equal counts in the order given, and does not touch the rows it was handed", () => {
    const rows = Array.from({ length: 10 }, (_, i) => part(`p${i}`, 1));
    const before = rows.map((r) => r.key);
    const { shown, folded } = foldParts(rows);
    expect(shown.map((r) => r.key)).toEqual(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "other"]);
    expect(folded.map((r) => r.key)).toEqual(["p7", "p8", "p9"]);
    expect(rows.map((r) => r.key)).toEqual(before);
  });

  it("lists nothing under Other when the folded parts count nothing", () => {
    const rows = [...Array.from({ length: 7 }, (_, i) => part(`p${i}`, i + 1)), part("x", 0), part("y", 0)];
    const { shown, folded } = foldParts(rows);
    expect(shown.at(-1)).toEqual({ key: "other", label: "Other", value: 0 });
    expect(folded).toEqual([]);
  });
});
