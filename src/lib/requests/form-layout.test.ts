import { describe, expect, it } from "vitest";
import { DEFAULT_FORM_LAYOUT, FORM_ITEMS, formLayoutFromForm, formLayoutOf, formLayoutToSave, parseFormLayout } from "./form-layout";

const all = (l: { sections: { left: string[]; right: string[] }[] }) => l.sections.flatMap((s) => [...s.left, ...s.right]);

describe("request form layouts", () => {
  it("are the usual form by default, with every field once", () => {
    expect(all(DEFAULT_FORM_LAYOUT).sort()).toEqual(FORM_ITEMS.map(([k]) => k).sort());
    expect(formLayoutOf(null)).toBe(DEFAULT_FORM_LAYOUT);
    expect(DEFAULT_FORM_LAYOUT.sections[1].title).toBe("Requester details");
  });

  it("never lose a field: stale and repeated keys go, missing ones join the last section", () => {
    const l = parseFormLayout({ sections: [{ title: " Triage ", left: ["categoryId", "nope", "categoryId"], right: ["priorityId"] }, { title: "", left: ["subject"] }] })!;
    expect(l.sections[0]).toEqual({ title: "Triage", left: ["categoryId"], right: ["priorityId"] });
    expect(l.sections[1].left.slice(0, 1)).toEqual(["subject"]);
    expect(all(l).sort()).toEqual(FORM_ITEMS.map(([k]) => k).sort());
    expect(all(l)).toContain("requesterId");
    expect(parseFormLayout("junk")).toBeNull();
    expect(parseFormLayout({ sections: [] })!.sections).toHaveLength(1);
  });

  it("read the template page: section, column and order of each field, and titles", () => {
    const form: Record<string, string> = { ftitle_1: "Triage", fsection_categoryId: "1", fcolumn_categoryId: "left", forder_categoryId: "1", fsection_priorityId: "1", fcolumn_priorityId: "right", forder_priorityId: "1" };
    for (const [k] of FORM_ITEMS) if (!(`fsection_${k}` in form)) form[`fsection_${k}`] = "2";
    const l = formLayoutFromForm((n) => form[n] ?? null);
    expect(l.sections[0]).toEqual({ title: "Triage", left: ["categoryId"], right: ["priorityId"] });
    expect(l.sections).toHaveLength(2);
    expect(all(l)).toHaveLength(FORM_ITEMS.length);
  });

  it("are stored only when they differ from the usual form, and kept when the page posts no designer", () => {
    // The page as it opens for a template on the usual form: every field where it already is.
    const form: Record<string, string> = {};
    DEFAULT_FORM_LAYOUT.sections.forEach((s, si) => {
      form[`ftitle_${si + 1}`] = s.title;
      for (const [col, keys] of [["left", s.left], ["right", s.right]] as const)
        keys.forEach((k, i) => Object.assign(form, { [`fsection_${k}`]: String(si + 1), [`fcolumn_${k}`]: col, [`forder_${k}`]: String(i + 1) }));
    });
    const get = (f: Record<string, string>) => (n: string) => f[n] ?? null;
    expect(formLayoutFromForm(get(form))).toEqual(DEFAULT_FORM_LAYOUT);
    expect(formLayoutToSave(get(form))).toBeNull();
    expect(formLayoutToSave(get({}))).toBeUndefined();
    const moved = { ...form, fsection_categoryId: "1", fcolumn_categoryId: "left", forder_categoryId: "0" };
    expect(formLayoutToSave(get(moved))!.sections[0].left[0]).toBe("categoryId");
    expect(formLayoutToSave(get({ ...moved, resetLayout: "on" }))).toBeNull();
  });
});
