import { describe, expect, it } from "vitest";
import { moveTo, neighbourOf } from "./sortable";

describe("reordering designer rows", () => {
  const rows = ["a", "b", "c", "d"];

  it("moves a row up or down to the place asked", () => {
    expect(moveTo(rows, "d", 1)).toEqual(["a", "d", "b", "c"]);
    expect(moveTo(rows, "a", 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveTo(rows, "b", 99)).toEqual(["a", "c", "d", "b"]);
    expect(moveTo(rows, "b", -1)).toEqual(["b", "a", "c", "d"]);
  });

  it("never moves the locked rows, nor puts anything above them", () => {
    expect(moveTo(rows, "a", 3, 2)).toEqual(rows);
    expect(moveTo(rows, "d", 0, 2)).toEqual(["a", "b", "d", "c"]);
  });

  it("takes the section and column from the row above, or below at the top", () => {
    expect(neighbourOf(["a", "d", "b", "c"], "d")).toBe("a");
    expect(neighbourOf(["d", "a", "b", "c"], "d")).toBe("a");
    // Locked rows (such as Title) have no section of their own to give.
    expect(neighbourOf(["a", "b", "d", "c"], "d", 2)).toBe("c");
    expect(neighbourOf(["a", "b", "d"], "d", 2)).toBeNull();
    expect(neighbourOf(["x"], "x")).toBeNull();
  });
});
