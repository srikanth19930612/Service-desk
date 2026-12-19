import { describe, expect, it } from "vitest";
import * as z from "zod";
import "./form-messages";
import { parseForm, zIdList, zText } from "./form";

const messageOf = (schema: z.ZodType, value: unknown) => {
  const r = schema.safeParse(value);
  return r.success ? null : r.error.issues[0].message;
};

describe("plain form messages (Phase 392)", () => {
  it("gives an empty field its own message, whether it arrives as null, undefined or empty text", () => {
    const requester = z.string().min(1, { error: "Choose a requester." });
    for (const empty of ["", null, undefined]) expect(messageOf(requester, empty)).toBe("Choose a requester.");
    // Also behind trim and a maximum, as most of the app's schemas are written.
    const subject = z.string().trim().min(1, { error: "Enter a subject." }).max(250);
    for (const empty of ["", "  ", null, undefined]) expect(messageOf(subject, empty)).toBe("Enter a subject.");
  });

  it("says Required. for a missing value whose schema has no message", () => {
    expect(messageOf(z.string(), null)).toBe("Required.");
    expect(messageOf(z.string().min(1), null)).toBe("Required.");
    expect(messageOf(z.string().min(1), "")).toBe("Required.");
    expect(messageOf(z.number(), undefined)).toBe("Required.");
    expect(messageOf(z.enum(["A", "B"]), undefined)).toBe("Required.");
    expect(messageOf(zText(), null)).toBe("Required.");
  });

  it("keeps a schema's own message over the plain ones", () => {
    expect(messageOf(z.string({ error: "Say who." }), null)).toBe("Say who.");
    expect(messageOf(z.string().max(3, { error: "Three at most." }), "four")).toBe("Three at most.");
    expect(messageOf(z.email({ error: "Not an address." }), "x")).toBe("Not an address.");
  });

  it("words limits, choices and formats for a person", () => {
    expect(messageOf(z.string().max(3), "four")).toBe("Use 3 characters or fewer.");
    expect(messageOf(z.string().min(8), "four")).toBe("Use at least 8 characters.");
    expect(messageOf(z.array(z.string()).min(1), [])).toBe("Choose at least one.");
    expect(messageOf(z.array(z.string()).max(2), ["a", "b", "c"])).toBe("Choose 2 or fewer.");
    expect(messageOf(z.coerce.number().min(1), "0")).toBe("Enter 1 or more.");
    expect(messageOf(z.number().positive(), 0)).toBe("Enter a number above 0.");
    expect(messageOf(z.number().max(100), 101)).toBe("Enter 100 or less.");
    expect(messageOf(z.coerce.number(), "abc")).toBe("Enter a number.");
    expect(messageOf(z.coerce.date(), "abc")).toBe("Enter a valid date.");
    expect(messageOf(z.enum(["A", "B"]), "C")).toBe("Choose one of the options.");
    expect(messageOf(z.email(), "x")).toBe("Enter a valid email address.");
    expect(messageOf(z.url(), "x")).toBe("Enter a full address, such as https://example.com.");
  });

  it("never shows the validator's own wording from a form", () => {
    const schema = z.object({ who: z.string().min(1, { error: "Choose a person." }), kind: z.enum(["A", "B"]), ids: zIdList, count: z.coerce.number().int().min(1) });
    const r = parseForm(schema, new FormData());
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const texts = Object.values(r.state?.fieldErrors ?? {}).flat().join(" ");
    expect(r.state?.fieldErrors?.who).toEqual(["Choose a person."]);
    expect(texts).not.toMatch(/expected|received|Invalid/);
  });
});
