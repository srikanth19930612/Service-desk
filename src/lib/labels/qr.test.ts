import { describe, expect, it } from "vitest";
import { qrMatrix } from "./qr";

describe("QR matrix", () => {
  it("is square, a valid version size, with the three finder patterns", () => {
    const m = qrMatrix("https://desk.example.com/assets/clx0abc123def456");
    const n = m.length;
    expect(m.every((row) => row.length === n)).toBe(true);
    expect((n - 21) % 4).toBe(0);
    // Each finder pattern has a dark 7x7 outline with a light ring and a dark 3x3 centre.
    for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
      expect(m[r0][c0]).toBe(true);
      expect(m[r0 + 6][c0 + 6]).toBe(true);
      expect(m[r0 + 1][c0 + 1]).toBe(false);
      expect(m[r0 + 3][c0 + 3]).toBe(true);
    }
  });

  it("refuses text outside printable ASCII", () => {
    expect(() => qrMatrix("")).toThrow();
    expect(() => qrMatrix("naïve")).toThrow();
  });
});
