import { describe, expect, it } from "vitest";
import { unseenLinks } from "./involved-unseen";

describe("unseenLinks (Phase 312)", () => {
  const options = [{ value: "a" }, { value: "b" }];

  it("counts the record's links its choices do not hold", () => {
    expect(unseenLinks(["a", "x", "y"], options)).toBe(2);
  });

  it("is zero when every link is offered, or nothing is linked", () => {
    expect(unseenLinks(["a", "b"], options)).toBe(0);
    expect(unseenLinks([], options)).toBe(0);
  });

  it("counts each link once", () => {
    expect(unseenLinks(["x", "x"], [])).toBe(1);
  });
});
