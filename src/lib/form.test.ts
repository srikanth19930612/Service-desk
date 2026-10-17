import { describe, expect, it } from "vitest";
import * as z from "zod";
import { formToObject, parseForm, zCheckbox, zIdList, zOptionalText } from "./form";

describe("formToObject", () => {
  it("turns repeated keys into arrays and skips Next action fields", () => {
    const fd = new FormData();
    fd.append("name", "Desk");
    fd.append("ids", "a");
    fd.append("ids", "b");
    fd.append("$ACTION_ID_123", "");
    expect(formToObject(fd)).toEqual({ name: "Desk", ids: ["a", "b"] });
  });
});

describe("field coercions", () => {
  const schema = z.object({ flag: zCheckbox, note: zOptionalText(), ids: zIdList });

  it("coerces missing checkbox to false and blank text to null", () => {
    expect(schema.parse({})).toEqual({ flag: false, note: null, ids: [] });
  });

  it("accepts a single id or many", () => {
    expect(schema.parse({ flag: "on", ids: "x" })).toEqual({ flag: true, note: null, ids: ["x"] });
    expect(schema.parse({ ids: ["x", "y"] }).ids).toEqual(["x", "y"]);
  });
});

describe("parseForm", () => {
  it("returns field errors for invalid input", () => {
    const fd = new FormData();
    fd.append("email", "nope");
    const result = parseForm(z.object({ email: z.email() }), fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.state?.fieldErrors?.email?.length).toBeGreaterThan(0);
  });
});
