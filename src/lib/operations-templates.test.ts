import { describe, expect, it } from "vitest";
import { contractFormValues, purchaseLinesAsText, purchaseTemplateLines, readPurchaseLines } from "./operations-templates";

const products = [{ id: "p1", name: "Standard business laptop 14-inch" }];

describe("purchase order templates", () => {
  it("read lines with an optional product and refuse bad ones", () => {
    const r = readPurchaseLines("Laptop for new starter; 2; 1,250.50; standard business laptop 14-inch\nDocking station; 2; 180\nCables", products);
    expect(r).toEqual({
      lines: [
        { productId: "p1", description: "Laptop for new starter", quantity: 2, unitPrice: 1250.5 },
        { productId: null, description: "Docking station", quantity: 2, unitPrice: 180 },
        { productId: null, description: "Cables", quantity: 1, unitPrice: 0 },
      ],
    });
    expect(purchaseLinesAsText(r.lines, products)).toBe("Laptop for new starter; 2; 1250.5; Standard business laptop 14-inch\nDocking station; 2; 180\nCables; 1; 0");
    expect(readPurchaseLines("Thing; 1.5", products).error).toMatch(/whole number/);
    expect(readPurchaseLines("Thing; 1; 5; Toaster", products).error).toMatch(/no product called "Toaster"/);
    expect(readPurchaseLines(Array.from({ length: 9 }, (_, i) => `Line ${i}`).join("\n"), products).error).toMatch(/Up to 8/);
    expect(purchaseTemplateLines([{ description: "x", quantity: 0, unitPrice: 1 }])).toEqual([]);
  });
});

describe("contract templates", () => {
  it("start today in the desk's zone and end the day before the anniversary", () => {
    const now = new Date("2026-01-30T20:00:00Z"); // already Jan 31 in Kolkata
    expect(contractFormValues({ defaults: { name: "Printer care", value: "1200" }, durationMonths: 1 }, "Asia/Kolkata", now)).toEqual({
      name: "Printer care",
      value: "1200",
      startDate: "2026-01-31",
      endDate: "2026-02-27",
    });
    expect(contractFormValues({ defaults: {}, durationMonths: 12 }, "UTC", new Date("2026-03-01T10:00:00Z"))).toMatchObject({ startDate: "2026-03-01", endDate: "2027-02-28" });
    expect(contractFormValues({ defaults: {}, durationMonths: null }, "UTC", now)).not.toHaveProperty("endDate");
  });
});
