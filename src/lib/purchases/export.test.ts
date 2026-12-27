// Phase 195: the purchase order list's Data Export (CSV): the reference's choices, the ticked ids
// taken from the address, and each order's line.
import { describe, expect, it } from "vitest";
import { EXPORT_CHOICES, EXPORT_LABELS, EXPORT_SELECTED_LIMIT, exportIds, isExportChoice, PURCHASE_EXPORT_HEADER, purchaseCsv, purchaseExportName, purchaseExportRow, type ExportOrder } from "@/lib/purchases/export";

const order = (over: Partial<ExportOrder> = {}): ExportOrder => ({
  number: 42,
  title: "Desks for the new floor",
  status: "ORDERED",
  currency: null,
  customFields: {},
  createdAt: new Date("2026-11-10T09:30:00Z"),
  updatedAt: new Date("2026-11-12T10:00:00Z"),
  requiredBy: new Date("2026-11-30T00:00:00Z"),
  expectedAt: null,
  orderedAt: new Date("2026-11-11T08:00:00Z"),
  closedAt: null,
  vendor: { name: "Acme Furniture" },
  requestedBy: { name: "Asha Rao" },
  owner: null,
  approvedBy: { name: "Ben Ode" },
  costCenter: { name: "Facilities" },
  glCode: null,
  site: { name: "Bengaluru" },
  ...over,
});
const ctx = { prefix: "PO-", currency: "INR", defs: [], zone: "Asia/Kolkata" };

describe("the reference's choices", () => {
  it("are all data, the current view and the selected rows, in its words", () => {
    expect(EXPORT_CHOICES).toEqual(["all", "view", "selected"]);
    expect(Object.values(EXPORT_LABELS)).toEqual(["All data (up to 10,000 records)", "All data from the current view", "Selected data from the current view"]);
    expect(isExportChoice("view")).toBe(true);
    expect(isExportChoice("everything")).toBe(false);
    expect(isExportChoice(undefined)).toBe(false);
  });

  it("take the ticked rows once each, without junk, at most a page's worth", () => {
    expect(exportIds(["a1", " a1 ", "", "b2", "x'; drop", "c".repeat(65)])).toEqual(["a1", "b2"]);
    expect(exportIds(Array.from({ length: 150 }, (_, i) => `id${i}`))).toHaveLength(EXPORT_SELECTED_LIMIT);
    expect(EXPORT_SELECTED_LIMIT).toBe(100);
  });
});

describe("an order's line", () => {
  it("has the order's own columns, its currency or the desk's, and its total", () => {
    expect(purchaseExportRow(order(), 12345.5, "SR-7", ctx)).toBe(
      "PO-42,Desks for the new floor,Ordered,Acme Furniture,Asha Rao,,Ben Ode,2026-11-10 15:00,2026-11-30,,2026-11-11 13:30,,2026-11-12 15:30,Facilities,,,,Bengaluru,SR-7,INR,12345.50",
    );
    expect(purchaseExportRow(order({ currency: "USD" }), 10, null, ctx).split(",").slice(-3)).toEqual(["", "USD", "10.00"]);
  });

  it("has the lines' cost centers and GL codes after the order's own, each once (Phase 266)", () => {
    const lines = [
      { costCenter: { name: "Facilities" }, glCode: { name: "6100" } },
      { costCenter: { name: "IT" }, glCode: null },
      { costCenter: { name: "Facilities" }, glCode: { name: "6100" } },
    ];
    const cells = purchaseExportRow(order({ lines }), 1, null, ctx);
    const at = PURCHASE_EXPORT_HEADER.indexOf("Item cost center");
    expect(PURCHASE_EXPORT_HEADER[at - 1]).toBe("GL code");
    expect(PURCHASE_EXPORT_HEADER[at + 1]).toBe("Item GL code");
    expect(cells).toContain(',Facilities,,"Facilities, IT",6100,Bengaluru,');
  });

  it("quotes commas and quotes, and keeps a spreadsheet from running a name as a formula", () => {
    const line = purchaseExportRow(order({ title: '=HYPERLINK("x")', vendor: { name: "Acme, Inc." } }), 0, null, ctx);
    expect(line.startsWith(`PO-42,"'=HYPERLINK(""x"")",Ordered,"Acme, Inc.",`)).toBe(true);
  });

  it("ends with the order's additional fields, as Setup names them", () => {
    const defs = [
      { key: "budget_code", label: "Budget code", type: "TEXT", options: null },
      { key: "urgent", label: "Urgent", type: "CHECKBOX", options: null },
    ] as never[];
    const line = purchaseExportRow(order({ customFields: { budget_code: "B-17" } }), 1, null, { ...ctx, defs });
    expect(line.split(",").slice(-3)).toEqual(["1.00", "B-17", ""]);
    const file = purchaseCsv([line], { defs });
    expect(file.startsWith("﻿")).toBe(true);
    const [header, first] = file.slice(1).split("\r\n");
    expect(header).toBe([...PURCHASE_EXPORT_HEADER, "Budget code", "Urgent"].join(","));
    expect(first).toBe(line);
  });
});

describe("the file", () => {
  it("is the header alone when nothing matches, and is named for the day", () => {
    expect(purchaseCsv([], { defs: [] })).toBe("﻿" + PURCHASE_EXPORT_HEADER.join(","));
    // 11 pm in London is already the next day in India.
    expect(purchaseExportName(new Date("2026-11-16T23:00:00Z"), "Asia/Kolkata")).toBe("purchase-orders-2026-11-17.csv");
    expect(purchaseExportName(new Date("2026-11-16T23:00:00Z"), "Europe/London")).toBe("purchase-orders-2026-11-16.csv");
  });
});
