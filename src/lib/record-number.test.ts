import { describe, expect, it } from "vitest";
import { MAX_RECORD_NUMBER, recordNumber } from "./record-number";

describe("recordNumber", () => {
  it("reads a number with or without its prefix", () => {
    expect(recordNumber("42")).toBe(42);
    expect(recordNumber(" INC-42 ")).toBe(42);
    expect(recordNumber("sr-7")).toBe(7);
  });

  it("refuses what is not a record number", () => {
    for (const raw of ["", "0", "-3", "4.5", "1e3", "0x10", "abc", "INC-", "12 34", undefined, 42]) expect(recordNumber(raw)).toBeNull();
  });

  it("refuses numbers the database cannot hold", () => {
    expect(recordNumber(String(MAX_RECORD_NUMBER))).toBe(MAX_RECORD_NUMBER);
    expect(recordNumber(String(MAX_RECORD_NUMBER + 1))).toBeNull();
    expect(recordNumber("12345678901")).toBeNull();
  });
});

describe("trailingRecordNumber and digitsRecordNumber", () => {
  it("read the number at the end, or the digits, within range", async () => {
    const { trailingRecordNumber, digitsRecordNumber } = await import("./record-number");
    expect(trailingRecordNumber("INC-12")).toBe(12);
    expect(trailingRecordNumber(" PB 3 ")).toBe(3);
    expect(trailingRecordNumber("printer")).toBeNull();
    expect(trailingRecordNumber("INC-12345678901")).toBeNull();
    expect(digitsRecordNumber("CH 1,234")).toBe(1234);
    expect(digitsRecordNumber("99999999999")).toBeNull();
    expect(digitsRecordNumber("")).toBeNull();
  });
});

describe("pageNumber", () => {
  it("keeps a page between 1 and the cap", async () => {
    const { MAX_PAGE, pageNumber } = await import("./record-number");
    expect(pageNumber("3")).toBe(3);
    expect(pageNumber("2.7")).toBe(2);
    for (const raw of [undefined, "", "0", "-4", "abc"]) expect(pageNumber(raw)).toBe(1);
    expect(pageNumber("1e20")).toBe(MAX_PAGE);
  });
});
