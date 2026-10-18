import { describe, expect, it } from "vitest";
import { CODE128_PATTERNS, CODE128_STOP, code128Values, code128Widths } from "./code128";

const sum = (s: string) => s.split("").reduce((n, c) => n + Number(c), 0);

describe("Code 128", () => {
  it("has 106 distinct symbol patterns of 11 modules and a 13-module stop", () => {
    expect(CODE128_PATTERNS).toHaveLength(106);
    expect(new Set(CODE128_PATTERNS).size).toBe(106);
    for (const p of CODE128_PATTERNS) {
      expect(p).toMatch(/^[1-4]{6}$/);
      expect(sum(p)).toBe(11);
      // Bars (odd positions) always add up to an even number of modules in Code 128.
      expect((Number(p[0]) + Number(p[2]) + Number(p[4])) % 2).toBe(0);
    }
    expect(sum(CODE128_STOP)).toBe(13);
  });

  it("encodes set B with the weighted checksum", () => {
    // Start B (104) + 'A'(33)*1 + 'B'(34)*2 = 205 -> 205 mod 103 = 102.
    expect(code128Values("AB")).toEqual([104, 33, 34, 102]);
    // 104 + 48*1 + 42*2 + 42*3 + 17*4 + 18*5 + 19*6 + 35*7 = 879 -> 879 mod 103 = 55.
    expect(code128Values("PJJ123C").at(-1)).toBe(55);
    const widths = code128Widths("AST-1042");
    // start + 8 characters + checksum = 10 symbols of 11 modules, plus the 13-module stop.
    expect(widths.reduce((a, b) => a + b, 0)).toBe(10 * 11 + 13);
    expect(widths.length % 2).toBe(1); // starts and ends with a bar
  });

  it("refuses text it cannot encode", () => {
    expect(() => code128Values("")).toThrow();
    expect(() => code128Values("naïve")).toThrow(/cannot be put/);
  });
});
