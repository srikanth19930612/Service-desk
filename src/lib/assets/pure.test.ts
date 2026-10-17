import { describe, expect, it } from "vitest";
import { csvRecords, CsvError, parseCsv } from "./csv";
import { bookValue } from "./value";

describe("csv", () => {
  it("handles quotes, doubled quotes, embedded newlines, CRLF and a BOM", () => {
    const text = '﻿name,notes\r\n"Laptop, 14""","line one\nline two"\r\nMonitor,plain\r\n';
    expect(parseCsv(text)).toEqual([
      ["name", "notes"],
      ['Laptop, 14"', "line one\nline two"],
      ["Monitor", "plain"],
    ]);
  });

  it("keeps empty fields, skips blank lines and keys records by normalised header", () => {
    const { headers, records } = csvRecords("Asset Tag,Serial number,User email\nAST-1,,a@b.c\n\nAST-2,SN2,\n");
    expect(headers).toEqual(["assettag", "serialnumber", "useremail"]);
    expect(records).toEqual([
      { assettag: "AST-1", serialnumber: "", useremail: "a@b.c" },
      { assettag: "AST-2", serialnumber: "SN2", useremail: "" },
    ]);
  });

  it("rejects unclosed quotes and oversized files", () => {
    expect(() => parseCsv('a\n"open')).toThrow(CsvError);
    expect(() => parseCsv("h\n1\n2\n3\n", 2)).toThrow(/more than 2 rows/);
    expect(parseCsv("h\n1\n2\n", 2)).toHaveLength(3);
  });
});

describe("book value", () => {
  const base = { purchaseCost: 1200, purchaseDate: new Date("2026-01-15T00:00:00Z"), usefulLifeMonths: 36, salvageValue: 0 };
  it("loses value evenly per whole month and stops at the salvage value", () => {
    expect(bookValue(base, new Date("2026-01-20T00:00:00Z"))).toBe(1200);
    expect(bookValue(base, new Date("2026-02-14T00:00:00Z"))).toBe(1200);
    expect(bookValue(base, new Date("2026-02-15T00:00:00Z"))).toBe(1166.67);
    expect(bookValue({ ...base, salvageValue: 300 }, new Date("2027-07-15T00:00:00Z"))).toBe(750);
    expect(bookValue({ ...base, salvageValue: 300 }, new Date("2035-01-01T00:00:00Z"))).toBe(300);
  });
  it("needs cost, date and life", () => {
    expect(bookValue({ ...base, usefulLifeMonths: null }, new Date())).toBeNull();
    expect(bookValue({ ...base, purchaseDate: null }, new Date())).toBeNull();
    expect(bookValue({ ...base, purchaseCost: null }, new Date())).toBeNull();
  });
});
