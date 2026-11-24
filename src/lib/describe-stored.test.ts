import { describe, expect, it } from "vitest";
import { describeStored } from "./describe-stored";

// Phase 294: a stored item that no longer reads, in words for the warning above an editor.
describe("describeStored", () => {
  it("joins the values in the order of the keys given, skipping empty ones", () => {
    expect(describeStored({ value: "x", type: "set", field: "f", other: 1 }, ["type", "field", "value"])).toBe("set f x");
    expect(describeStored({ type: "custom", actionIds: ["a", "b"] }, ["type", "actionIds"])).toBe("custom a, b");
    expect(describeStored({ type: "set", value: "" }, ["type", "field", "value"])).toBe("set");
  });

  it("falls back to every value, the JSON or the text, at most 120 characters", () => {
    expect(describeStored({ a: 1, b: { c: 2 } })).toBe('1 {"c":2}');
    expect(describeStored({ z: null }, ["type"])).toBe('{"z":null}');
    expect(describeStored("junk")).toBe("junk");
    expect(describeStored(null)).toBe("(empty)");
    expect(describeStored({ type: "x".repeat(200) })).toHaveLength(120);
  });
});