import { describe, expect, it } from "vitest";
import { levelOutcome } from "./approval-rule";

describe("an approval level's outcome", () => {
  it("follows the first decision under Anyone and First response", () => {
    expect(levelOutcome("ANYONE", "APPROVED", ["APPROVED", "PENDING"])).toBe("APPROVED");
    expect(levelOutcome("ANYONE", "REJECTED", ["REJECTED", "PENDING"])).toBe("REJECTED");
    expect(levelOutcome("FIRST_RESPONSE", "REJECTED", ["REJECTED", "PENDING", "PENDING"])).toBe("REJECTED");
  });

  it("waits for everyone under Everyone, and any rejection rejects", () => {
    expect(levelOutcome("EVERYONE", "APPROVED", ["APPROVED", "PENDING"])).toBeNull();
    expect(levelOutcome("EVERYONE", "APPROVED", ["APPROVED", "APPROVED"])).toBe("APPROVED");
    expect(levelOutcome("EVERYONE", "REJECTED", ["APPROVED", "REJECTED"])).toBe("REJECTED");
  });
});
