// Phase 272: which fields a form says were changed, against the values they were drawn with.
import { describe, expect, it } from "vitest";
import { changedNames, differsFromDrawn } from "./changed-fields";

const option = (value: string, drawn = false, selected = drawn) => ({ value, defaultSelected: drawn, selected });

describe("differsFromDrawn", () => {
  it("compares a select's choice with the option drawn as chosen", () => {
    expect(differsFromDrawn({ type: "select-one", value: "b", options: [option("a", true, false), option("b", false, true)] })).toBe(true);
    // Changed and put back: no longer a change.
    expect(differsFromDrawn({ type: "select-one", value: "a", options: [option("a", true), option("b")] })).toBe(false);
  });

  it("reads a select drawn with nothing chosen as showing its first option", () => {
    expect(differsFromDrawn({ type: "select-one", value: "", options: [option(""), option("x")] })).toBe(false);
    expect(differsFromDrawn({ type: "select-one", value: "x", options: [option(""), option("x", false, true)] })).toBe(true);
  });

  it("compares a multiple select's whole choice", () => {
    expect(differsFromDrawn({ type: "select-multiple", value: "a", options: [option("a", true), option("b", true)] })).toBe(false);
    expect(differsFromDrawn({ type: "select-multiple", value: "a", options: [option("a", true), option("b", true, false)] })).toBe(true);
  });

  it("compares boxes by ticked and text by its drawn value", () => {
    expect(differsFromDrawn({ type: "checkbox", value: "on", checked: true, defaultChecked: false })).toBe(true);
    expect(differsFromDrawn({ type: "checkbox", value: "on", checked: false, defaultChecked: false })).toBe(false);
    expect(differsFromDrawn({ type: "text", value: "Printer", defaultValue: "Printer" })).toBe(false);
    expect(differsFromDrawn({ type: "text", value: "Printer 2", defaultValue: "Printer" })).toBe(true);
    expect(differsFromDrawn({ type: "textarea", value: "", defaultValue: "" })).toBe(false);
  });
});

describe("changedNames", () => {
  it("reads one name or several, ignoring empty ones", () => {
    expect([...changedNames({ changed: "priorityId" })]).toEqual(["priorityId"]);
    expect([...changedNames({ changed: ["statusId", "", "groupId"] })]).toEqual(["statusId", "groupId"]);
    expect(changedNames({}).size).toBe(0);
  });
});
