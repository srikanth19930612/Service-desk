import { describe, expect, it } from "vitest";
import { safeLocalPath } from "./safe-redirect";

describe("safeLocalPath", () => {
  it("keeps paths on this site", () => {
    expect(safeLocalPath("/requests/42?tab=details")).toBe("/requests/42?tab=details");
    expect(safeLocalPath("/portal")).toBe("/portal");
  });

  it("refuses anything that leaves the site", () => {
    const bad = [
      "//evil.example",
      "/\\evil.example",
      "/\\/evil.example",
      "https://evil.example",
      "/%5Cevil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "evil.example",
      "",
      null,
      undefined,
    ];
    for (const b of bad) expect(safeLocalPath(b), String(b)).toBeNull();
  });
});
