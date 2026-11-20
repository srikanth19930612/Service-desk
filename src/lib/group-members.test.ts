import { describe, expect, it } from "vitest";
import { keepUndrawn } from "./group-members";

describe("a list saved from a form that drew only part of it", () => {
  const drawn = (id: string) => id.startsWith("on");

  it("holds what was ticked and the stored entries the form never drew", () => {
    expect(keepUndrawn(["on1", "off1", "on2"], ["on2", "on3"], drawn)).toEqual(["on2", "on3", "off1"]);
  });

  it("loses a drawn entry left unticked", () => {
    expect(keepUndrawn(["on1"], [], drawn)).toEqual([]);
  });

  it("keeps every entry when the form drew none of them", () => {
    expect(keepUndrawn(["off1", "off2"], [], drawn)).toEqual(["off1", "off2"]);
  });

  it("lists each entry once", () => {
    expect(keepUndrawn(["off1", "on1"], ["on1", "on1", "off1"], drawn)).toEqual(["on1", "off1"]);
  });
});
