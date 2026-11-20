import { describe, expect, it } from "vitest";
import { postedCells } from "./priority-matrix";

describe("the cells a posted priority matrix holds", () => {
  it("are read from the cell fields, empty as none", () => {
    expect(
      postedCells([
        ["cell:i1:u1", "p1"],
        ["cell:i1:u2", ""],
        ["cell:i2:u1", "  "],
      ]),
    ).toEqual([
      { impactId: "i1", urgencyId: "u1", priorityId: "p1" },
      { impactId: "i1", urgencyId: "u2", priorityId: null },
      { impactId: "i2", urgencyId: "u1", priorityId: null },
    ]);
  });

  it("leave out anything that is not a whole cell field, and take the last of a repeated one", () => {
    expect(postedCells([["cell:i1", "p1"], ["cell::u1", "p1"], ["cell:i1:", "p1"], ["cells:i1:u1", "p1"], ["cell:i1:u1:x", "p1"], ["$ACTION_ID", "x"], ["cell:i3:u3", "p1"], ["cell:i3:u3", "p2"]])).toEqual([
      { impactId: "i3", urgencyId: "u3", priorityId: "p2" },
    ]);
  });

  it("leave out files", () => {
    expect(postedCells([["cell:i1:u1", new File(["x"], "x.txt")]])).toEqual([]);
  });
});
