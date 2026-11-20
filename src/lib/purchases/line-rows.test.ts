import { describe, expect, it } from "vitest";
import { lineRowsFor, postedLineRows, PURCHASE_LINE_ROWS, PURCHASE_MAX_LINES } from "./line-rows";

describe("the order form's line rows", () => {
  it("draws the usual rows for a new or short order", () => {
    expect([0, 1, 3, 6].map(lineRowsFor)).toEqual([8, 8, 8, 8]);
    expect(PURCHASE_LINE_ROWS).toBe(8);
  });

  it("draws every line of a longer order, with empty rows after them", () => {
    expect([7, 8, 12, 40].map(lineRowsFor)).toEqual([9, 10, 14, 42]);
  });

  it("stops adding empty rows at the most an order holds", () => {
    expect([98, 99, 100].map(lineRowsFor)).toEqual([100, 100, 100]);
    expect(PURCHASE_MAX_LINES).toBe(100);
  });

  it("never draws fewer rows than there are lines", () => {
    for (const stored of [0, 8, 9, 57, 100, 101, 250]) expect(lineRowsFor(stored)).toBeGreaterThanOrEqual(stored);
    expect(lineRowsFor(250)).toBe(250);
  });
});

describe("the rows a posted order form holds", () => {
  const row = (i: number) => [`line_product_${i}`, `line_desc_${i}`, `line_part_${i}`, `line_qty_${i}`, `line_price_${i}`, `line_tax_${i}`, `line_cc_${i}`, `line_gl_${i}`];

  it("are read from the field names, however many there are", () => {
    const names = ["title", "vendorId", ...Array.from({ length: 12 }, (_, i) => row(i)).flat(), "notes"];
    expect(postedLineRows(names)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it("come back in order, once each, whatever order the fields arrive in", () => {
    expect(postedLineRows(["line_desc_10", "line_qty_2", "line_desc_2", "line_product_0", "line_gl_10"])).toEqual([0, 2, 10]);
  });

  it("leave out anything that is not a line field", () => {
    expect(postedLineRows(["line_desc_", "line_desc_x", "line_desc_-1", "line_desc_1.5", "line_other_3", "xline_desc_4", "line_desc_5x", "line_desc_12345", "line_desc_007", "line_qty_01", "lines", "seenHistory", "lineRowsDrawn"])).toEqual([]);
  });
});
