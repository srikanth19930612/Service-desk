import { describe, expect, it } from "vitest";
import { keepUndrawn, REMOVE_KEPT_FIELD, removedKept } from "./group-members";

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

  // Phase 310: the forms name the entries they keep, each with a Remove box.
  it("drops a kept entry the person asked to remove, and only it", () => {
    expect(keepUndrawn(["off1", "off2", "on1"], ["on1"], drawn, ["off1"])).toEqual(["on1", "off2"]);
  });

  it("does not let Remove take off what was ticked, or add anything", () => {
    expect(keepUndrawn(["off1", "on1"], ["on1"], drawn, ["on1", "stranger"])).toEqual(["on1", "off1"]);
  });
});

describe("removedKept (Phase 310)", () => {
  it("reads the Remove boxes once each", () => {
    const form = new FormData();
    for (const v of ["a", "b", "a", ""]) form.append(REMOVE_KEPT_FIELD, v);
    expect(removedKept(form)).toEqual(["a", "b"]);
  });
});
