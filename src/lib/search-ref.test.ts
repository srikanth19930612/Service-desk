import { describe, expect, it } from "vitest";
import { parseReference, prefixFits } from "./search-ref";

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
