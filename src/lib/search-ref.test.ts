import { describe, expect, it } from "vitest";
import { listSearchNumber, parseReference, prefixFits, referenceNumberFor } from "./search-ref";

describe("parseReference", () => {
  it("reads numbers and references in common shapes", () => {
    expect(parseReference("42")).toEqual({ number: 42, prefix: "" });
    expect(parseReference("#42")).toEqual({ number: 42, prefix: "" });
    expect(parseReference("INC-42")).toEqual({ number: 42, prefix: "INC" });
    expect(parseReference("ch 3")).toEqual({ number: 3, prefix: "CH" });
    expect(parseReference(" sol-5 ")).toEqual({ number: 5, prefix: "SOL" });
  });

  it("ignores ordinary words and zero", () => {
    expect(parseReference("printer 3rd floor")).toBeNull();
    expect(parseReference("vpn")).toBeNull();
    expect(parseReference("0")).toBeNull();
    expect(parseReference("12345678901")).toBeNull();
  });
});

describe("prefixFits", () => {
  it("matches configured prefixes regardless of punctuation and case", () => {
    expect(prefixFits("INC", "INC-")).toBe(true);
    expect(prefixFits("PRJ", "PRJ-")).toBe(true);
    expect(prefixFits("CH", "INC-")).toBe(false);
    expect(prefixFits("", "INC-")).toBe(true);
  });
});

describe("referenceNumberFor (Phase 405)", () => {
  it("reads a number only when its letters fit the module's prefix", () => {
    expect(referenceNumberFor("CHM-3", "CHM-")).toBe(3);
    expect(referenceNumberFor("chm 3", "CHM-")).toBe(3);
    expect(referenceNumberFor("#3", "CHM-")).toBe(3);
    expect(referenceNumberFor("3", "CHM-")).toBe(3);
    expect(referenceNumberFor("RQM-3", "CHM-")).toBeNull();
    expect(referenceNumberFor("pump 3", "CHM-")).toBeNull();
    expect(referenceNumberFor("pump", "CHM-")).toBeNull();
  });
});

describe("listSearchNumber (Phase 405)", () => {
  const prefixes = ["INC-", "SR-"];

  it("keeps what the list's box read before: a number, or one after a hyphenated prefix", () => {
    expect(listSearchNumber("42", prefixes)).toBe(42);
    expect(listSearchNumber("INC-42", prefixes)).toBe(42);
    expect(listSearchNumber(" 42 ")).toBe(42);
    // Any letters before a hyphen, as recordNumber always took them.
    expect(listSearchNumber("room-5", prefixes)).toBe(5);
  });

  it("reads the references the global search accepts", () => {
    expect(listSearchNumber("#42", prefixes)).toBe(42);
    expect(listSearchNumber("#42")).toBe(42);
    expect(listSearchNumber("inc 42", prefixes)).toBe(42);
    expect(listSearchNumber("sr 7", prefixes)).toBe(7);
    expect(listSearchNumber("INC#42", prefixes)).toBe(42);
  });

  it("leaves a word before a number as text unless it is a request prefix", () => {
    expect(listSearchNumber("floor 3", prefixes)).toBeNull();
    expect(listSearchNumber("ch 3", prefixes)).toBeNull();
    // Without the prefixes handed in, no lettered reference without a hyphen counts.
    expect(listSearchNumber("inc 42")).toBeNull();
    expect(listSearchNumber("printer on floor 3", prefixes)).toBeNull();
    expect(listSearchNumber("0", prefixes)).toBeNull();
    expect(listSearchNumber("", prefixes)).toBeNull();
  });
});
