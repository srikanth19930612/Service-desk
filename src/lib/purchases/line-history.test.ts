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

  it("compares dates by their UTC day", () => {
    expect(sameDay(new Date("2031-01-01T10:30:00Z"), new Date("2031-01-01T00:00:00Z"))).toBe(true);
    expect(sameDay(new Date("2031-01-01T23:30:00Z"), new Date("2031-01-02T00:00:00Z"))).toBe(false);
    expect(sameDay(null, null)).toBe(true);
    expect(sameDay(null, undefined)).toBe(true);
    expect(sameDay(null, new Date("2031-01-01T00:00:00Z"))).toBe(false);
  });
});
