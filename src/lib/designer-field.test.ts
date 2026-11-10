import { describe, expect, it } from "vitest";
import { uniqueFieldKey } from "./designer-field";

describe("a new field's key", () => {
  it("comes from the label, numbered when taken", () => {
    expect(uniqueFieldKey("Cost centre", [])).toBe("cost_centre");
    expect(uniqueFieldKey("Cost centre", ["cost_centre"])).toBe("cost_centre_2");
    expect(uniqueFieldKey("Cost centre", ["cost_centre", "COST_CENTRE_2"])).toBe("cost_centre_3");
    // Starts with a letter, fits the pattern, never empty.
    expect(uniqueFieldKey("2nd floor", [])).toBe("f_2nd_floor");
    expect(uniqueFieldKey("***", [])).toBe("field");
    expect(uniqueFieldKey("x".repeat(60), []).length).toBeLessThanOrEqual(40);
  });
});
