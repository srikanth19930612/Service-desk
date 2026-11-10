import { describe, expect, it } from "vitest";
import { collapseDiff, isUnchanged, lineDiff } from "./diff";

const show = (before: string, after: string) => lineDiff(before, after).map((l) => `${l.type === "same" ? " " : l.type === "add" ? "+" : "-"}${l.text}`);

describe("lineDiff", () => {
  it("marks kept, removed and added lines", () => {
    expect(show("a\nb\nc", "a\nx\nc")).toEqual([" a", "-b", "+x", " c"]);
    expect(show("a\nb", "a\nb\nc")).toEqual([" a", " b", "+c"]);
    expect(show("", "new")).toEqual(["+new"]);
    expect(show("old", "")).toEqual(["-old"]);
  });

  it("finds the longest common run when lines move", () => {
    expect(show("1\n2\n3\n4", "2\n3\n1\n4")).toEqual(["-1", " 2", " 3", "+1", " 4"]);
  });

  it("treats CRLF and LF the same", () => {
    expect(isUnchanged(lineDiff("a\r\nb", "a\nb"))).toBe(true);
  });

  it("falls back to replace for very large changes", () => {
    const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join("\n");
    const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join("\n");
    const d = lineDiff(a, b);
    expect(d.filter((l) => l.type === "del")).toHaveLength(3000);
    expect(d.filter((l) => l.type === "add")).toHaveLength(3000);
  });
});

describe("collapseDiff", () => {
  it("keeps context around changes and folds long unchanged runs", () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n");
    const after = before.replace("line 10", "LINE 10");
    const hunks = collapseDiff(lineDiff(before, after));
    expect(hunks.map((h) => (h.kind === "skip" ? `skip ${h.count}` : h.lines.length))).toEqual(["skip 8", 6, "skip 7"]);
  });
});
