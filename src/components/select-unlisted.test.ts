import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Select, UNLISTED_CHOICE_LABEL } from "./ui";

// Phase 295: a select keeps a stored choice its list no longer offers, listed and chosen.
const options = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" },
];
const html = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(Select, { name: "f", options, ...props } as never));
const unlisted = (value: string) => `<option value="${value}" selected="">${UNLISTED_CHOICE_LABEL}</option>`;

describe("Select and a stored choice it does not list", () => {
  it("lists it after the options and keeps it chosen, with or without a placeholder", () => {
    expect(html({ defaultValue: "gone", placeholder: "— None —" })).toContain(unlisted("gone"));
    expect(html({ defaultValue: "gone" })).toContain(unlisted("gone"));
    expect(html({ defaultValue: "gone" })).not.toContain('<option value="a" selected');
  });

  it("does the same for a controlled select while its value is not listed", () => {
    expect(html({ value: "gone", onChange: () => {} })).toContain(unlisted("gone"));
    expect(html({ value: "b", onChange: () => {} })).not.toContain(UNLISTED_CHOICE_LABEL);
  });

  it("adds nothing for a listed or empty value, several choices, or when told not to", () => {
    expect(html({ defaultValue: "a" })).not.toContain(UNLISTED_CHOICE_LABEL);
    expect(html({ defaultValue: "", placeholder: "— None —" })).not.toContain(UNLISTED_CHOICE_LABEL);
    expect(html({})).not.toContain(UNLISTED_CHOICE_LABEL);
    expect(html({ defaultValue: ["gone"], multiple: true })).not.toContain(UNLISTED_CHOICE_LABEL);
    expect(html({ defaultValue: "gone", keepUnlisted: false })).not.toContain(UNLISTED_CHOICE_LABEL);
  });

  it("does not pass its own setting on to the page", () => {
    expect(html({ defaultValue: "a", keepUnlisted: false })).not.toContain("keepunlisted");
  });
});
