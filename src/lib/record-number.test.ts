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
