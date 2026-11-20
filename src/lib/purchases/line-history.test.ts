import { describe, expect, it } from "vitest";
import { lineKey, linesChange, linesSummary, sameDay, sameLines, type LineValues } from "./line-history";

// A stored decimal, as the database hands it back (Number reads it through toString).
const decimal = (text: string) => ({ toString: () => text });
const stored: LineValues = { productId: null, serviceId: null, description: "Mouse", quantity: 2, unitPrice: decimal("10.00"), partNumber: null, taxRate: decimal("0.00"), costCenterId: null, glCodeId: null };
const cable: LineValues = { description: "Cable", quantity: 1, unitPrice: 5, taxRate: 18 };

describe("purchase order line history", () => {
  it("counts a posted line as the stored one when only its spelling differs", () => {
    expect(sameLines([stored], [{ description: "Mouse", quantity: 2, unitPrice: 10, taxRate: 0 }])).toBe(true);
    expect(sameLines([stored], [{ description: "Mouse", quantity: "2", unitPrice: "10", taxRate: "" }])).toBe(true);
    // Empty, missing and null ids and part numbers are all none.
    expect(sameLines([stored], [{ productId: "", serviceId: undefined, description: "Mouse", quantity: 2, unitPrice: "10.00", partNumber: "", taxRate: null, costCenterId: "", glCodeId: undefined }])).toBe(true);
    expect(lineKey({ ...stored, taxRate: decimal("0.00") })).toEqual(lineKey({ ...stored, taxRate: 0 }));
  });

  it("counts a swap of two lines as a change", () => {
    expect(sameLines([stored, cable], [stored, cable])).toBe(true);
    expect(sameLines([stored, cable], [cable, stored])).toBe(false);
    expect(sameLines([stored, cable], [stored])).toBe(false);
  });

  it("counts a change of quantity, price, part number, cost centre or GL code", () => {
    for (const patch of [{ quantity: 3 }, { unitPrice: "10.01" }, { partNumber: "M-1" }, { costCenterId: "cc1" }, { glCodeId: "gl1" }, { taxRate: 5 }, { description: "Keyboard" }, { productId: "p1" }]) {
      expect(sameLines([stored], [{ ...stored, ...patch }])).toBe(false);
    }
  });

  it("sums the lines up for the history, with the tax when there is one", () => {
    expect(linesSummary([stored, cable])).toBe("2 × Mouse at 10.00; 1 × Cable at 5.00, tax 18%");
    expect(linesSummary([{ ...cable, taxRate: decimal("12.50") }])).toBe("1 × Cable at 5.00, tax 12.5%");
    expect(linesSummary([])).toBeNull();
  });

  it("gives one Lines change, or none for the same lines", () => {
    expect(linesChange([stored], [{ description: "Mouse", quantity: 2, unitPrice: "10", taxRate: "" }])).toBeNull();
    expect(linesChange([stored], [{ ...stored, quantity: 3 }])).toEqual({ field: "lines", label: "Lines", from: "2 × Mouse at 10.00", to: "3 × Mouse at 10.00" });
    expect(linesChange([], [cable])).toEqual({ field: "lines", label: "Lines", from: null, to: "1 × Cable at 5.00, tax 18%" });
    expect(linesChange([cable], [])).toMatchObject({ from: "1 × Cable at 5.00, tax 18%", to: null });
  });

  it("says which details changed when the summary reads the same before and after", () => {
    expect(linesChange([stored, cable], [{ ...stored, costCenterId: "cc1", partNumber: "M-1" }, cable])).toEqual({
      field: "lines",
      label: "Lines",
      from: "2 × Mouse at 10.00; 1 × Cable at 5.00, tax 18%",
      to: "2 × Mouse at 10.00; 1 × Cable at 5.00, tax 18% (changed: line 1 part number and cost centre)",
    });
    expect(linesChange([stored], [{ ...stored, productId: "p1" }])?.to).toBe("2 × Mouse at 10.00 (changed: line 1 product)");
  });

  // Phase 277: orders with many lines are edited like any other, and their summary is cut short.
  describe("for an order whose summary is cut short", () => {
    const many = (n: number): LineValues[] => Array.from({ length: n }, (_, i) => ({ description: `Replacement toner cartridge ${i + 1}`, quantity: i + 1, unitPrice: 10 }));

    it("ends the summary with how many lines there are", () => {
      const text = linesSummary(many(12))!;
      expect(text.startsWith("1 × Replacement toner cartridge 1 at 10.00; 2 × Replacement toner cartridge 2 at 10.00; ")).toBe(true);
      expect(text.endsWith("… (12 lines)")).toBe(true);
      expect(text.length).toBe(300 + "… (12 lines)".length);
      // A short one is as before.
      expect(linesSummary(many(2))).toBe("1 × Replacement toner cartridge 1 at 10.00; 2 × Replacement toner cartridge 2 at 10.00");
    });

    it("shows a line added or removed past the cut", () => {
      const change = linesChange(many(12), many(13))!;
      expect([change.from?.endsWith("… (12 lines)"), change.to?.endsWith("… (13 lines)")]).toEqual([true, true]);
      expect(change.from).not.toBe(change.to);
    });

    it("names the line whose quantity, price or description changed past the cut", () => {
      const after = many(12).map((l, i) => (i === 11 ? { ...l, quantity: 40 } : l));
      const change = linesChange(many(12), after)!;
      expect(change.to).toBe(`${change.from} (changed: line 12)`);
      // A detail the summary never shows is still named, beside a line changed out of sight.
      const both = many(12).map((l, i) => (i === 9 ? { ...l, partNumber: "T-10" } : i === 11 ? { ...l, unitPrice: 11, glCodeId: "gl1" } : l));
      expect(linesChange(many(12), both)!.to).toBe(`${change.from} (changed: line 10 part number, line 12)`);
    });

    it("names the first lines and counts the rest when many changed past the cut", () => {
      const after = many(20).map((l, i) => (i >= 10 ? { ...l, quantity: 99 } : l));
      const change = linesChange(many(20), after)!;
      expect(change.to).toBe(`${change.from} (changed: line 11, line 12, line 13, line 14, line 15, line 16 and 4 more)`);
    });
  });

  it("compares dates by their UTC day", () => {
    expect(sameDay(new Date("2031-01-01T10:30:00Z"), new Date("2031-01-01T00:00:00Z"))).toBe(true);
    expect(sameDay(new Date("2031-01-01T23:30:00Z"), new Date("2031-01-02T00:00:00Z"))).toBe(false);
    expect(sameDay(null, null)).toBe(true);
    expect(sameDay(null, undefined)).toBe(true);
    expect(sameDay(null, new Date("2031-01-01T00:00:00Z"))).toBe(false);
  });
});
