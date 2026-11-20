import { describe, expect, it } from "vitest";
import { choiceLabel, listedOrChosen } from "./kept-choices";

describe("choices already made, listed beside those offered now", () => {
  it("adds the chosen ids to what is listed, and nothing when none is chosen", () => {
    expect(listedOrChosen({ isActive: true }, ["a", "b"])).toEqual({ OR: [{ isActive: true }, { id: { in: ["a", "b"] } }] });
    expect(listedOrChosen({ isActive: true }, [])).toEqual({ isActive: true });
  });

  it("says when a choice is switched off", () => {
    expect(choiceLabel("Closed", false)).toBe("Closed (inactive)");
    expect(choiceLabel("Closed", true)).toBe("Closed");
    expect(choiceLabel("Closed", undefined)).toBe("Closed");
  });
});
