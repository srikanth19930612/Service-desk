import { describe, expect, it } from "vitest";
import { choicesFor, itemFits, parseCategoryChoices, requesterItemLabel, withParentNames } from "./category-choices";
import { applyCustomValues, portalFormDefs, type CustomFieldDef } from "./custom-fields";
import { parseRequesterLayout, requesterFieldConfig, requesterLayoutFromForm } from "./form-layout";

const make: CustomFieldDef = {
  key: "make",
  label: "Make",
  type: "SELECT",
  options: [
    { key: "acme", label: "Acme" },
    { key: "bolt", label: "Bolt" },
    { key: "cato", label: "Cato" },
  ],
  required: false,
  showInPortal: true,
  isActive: true,
  categoryChoices: { cameras: ["cato", "acme", "gone"], doors: ["bolt"], empty: [] },
};

describe("choices that follow the category", () => {
  it("offer the category's own, in its order, and nothing without one", () => {
    expect(choicesFor(make, "cameras").map((o) => o.label)).toEqual(["Cato", "Acme"]);
    expect(choicesFor(make, "doors").map((o) => o.key)).toEqual(["bolt"]);
    for (const none of ["empty", "unknown", "constructor", "", null, undefined]) expect(choicesFor(make, none)).toEqual([]);
  });

  it("offer everything for a field that does not follow it", () => {
    for (const plain of [null, undefined, [], "x"]) expect(choicesFor({ ...make, categoryChoices: plain }, "doors")).toHaveLength(3);
    expect(parseCategoryChoices({ a: ["x", "x", 3], b: "no" })).toEqual({ a: ["x"], b: [] });
  });

  const apply = (value: string | undefined, id: string | null, more: object = {}, def = make) => applyCustomValues([def], value === undefined ? {} : { make: value }, { audience: "portal", category: { id, changed: true }, ...more });

  it("are checked when a request is saved", () => {
    expect(apply("acme", "cameras")).toEqual({ values: { make: "acme" }, errors: {} });
    expect(apply("bolt", "cameras").errors).toEqual({ "cf.make": ["Choose from the list."] });
    expect(apply("acme", null).errors).toEqual({ "cf.make": ["Choose from the list."] });
  });

  it("keep a stored value only while the category stays", () => {
    const existing = { make: "bolt" };
    expect(apply("bolt", "cameras", { existing, category: { id: "cameras", changed: false } }).values).toEqual({ make: "bolt" });
    expect(apply("bolt", "cameras", { existing }).errors).toEqual({ "cf.make": ["Choose from the list."] });
    expect(apply("", "cameras", { existing })).toEqual({ values: {}, errors: {} });
  });

  it("are not insisted on where the category offers none", () => {
    const must = { ...make, required: true };
    expect(apply("", "cameras", {}, must).errors).toEqual({ "cf.make": ["Required."] });
    expect(apply("", "empty", {}, must).errors).toEqual({});
  });

  it("do not hold back automation, which has no form", () => {
    expect(applyCustomValues([make], { make: "bolt" }, { audience: "system" }).values).toEqual({ make: "bolt" });
  });
});

describe("items", () => {
  it("are offered on their own kind of request, or on both", () => {
    expect(itemFits({ kind: null }, "INCIDENT")).toBe(true);
    expect(itemFits({ kind: "INCIDENT" }, "INCIDENT")).toBe(true);
    expect(itemFits({ kind: "SERVICE_REQUEST" }, "INCIDENT")).toBe(false);
    expect(itemFits({ kind: "SERVICE_REQUEST" }, undefined)).toBe(true);
  });

  it("are named for requesters by the kind", () => {
    expect([requesterItemLabel("INCIDENT"), requesterItemLabel("SERVICE_REQUEST"), requesterItemLabel(undefined)]).toEqual(["Issue type", "Requested service", "Item"]);
  });

  it("say where they belong in a list that stands alone, only when a name is used twice", () => {
    const options = {
      category: [{ value: "c1", label: "Cameras" }, { value: "c2", label: "Doors" }],
      subCategory: [{ value: "s1", label: "Other", parent: "c1" }, { value: "s2", label: "Other", parent: "c2" }, { value: "s3", label: "Locks", parent: "c2" }],
      item: [{ value: "i1", label: "Other issue", parent: "s1" }, { value: "i2", label: "Other issue", parent: "s3" }, { value: "i3", label: "Jammed", parent: "s3" }],
    };
    expect(withParentNames(options, "subCategory").map((o) => o.label)).toEqual(["Other (Cameras)", "Other (Doors)", "Locks"]);
    expect(withParentNames(options, "item").map((o) => o.label)).toEqual(["Other issue (Cameras > Other)", "Other issue (Doors > Locks)", "Jammed"]);
    const plain = { item: [{ value: "i3", label: "Jammed" }] };
    expect(withParentNames(plain, "item")).toBe(plain.item);
  });
});

describe("a requester view's own fields", () => {
  it("leave out a field kept for the forms that place it", () => {
    const defs = [{ key: "make", portalPlacedOnly: true }, { key: "phone", portalPlacedOnly: false }, { key: "old" }];
    expect(portalFormDefs(defs, []).map((d) => d.key)).toEqual(["phone", "old"]);
    expect(portalFormDefs(defs, ["make"]).map((d) => d.key)).toEqual(["make", "phone", "old"]);
  });

  it("can be mandatory for requesters: only ones it shows and lets them fill in", () => {
    const stored = { sections: [{ title: "", left: ["categoryId", "impactId", "cf.make"], right: [] }], readOnly: ["impactId"], required: ["categoryId", "impactId", "siteId", "cf.make", "cf.ghost", "questions"] };
    const view = parseRequesterLayout(stored)!;
    expect(view.required).toEqual(["categoryId", "cf.make"]);
    // Technicians' settings stay; a field the template hides is not asked for.
    expect(requesterFieldConfig({ "cf.make": { hidden: true }, siteId: { required: true } }, view)).toEqual({ "cf.make": { hidden: true }, siteId: { required: true }, categoryId: { required: true } });
    // An edit: what the request never had is not asked for.
    expect(requesterFieldConfig({ siteId: { required: true } }, view, { categoryId: null })).toEqual({ siteId: { required: true } });
    expect(requesterFieldConfig({}, view, { categoryId: "c1" })).toEqual({ categoryId: { required: true } });
    // A view without any is stored, and read, as it always was.
    expect(Object.keys(parseRequesterLayout({ ...stored, required: ["siteId"] })!)).toEqual(["sections", "readOnly"]);
  });

  it("are read from the template page", () => {
    const form: Record<string, string> = { rsection_subject: "1", rsection_categoryId: "1", rrequired_categoryId: "on", "rsection_cf.make": "1", "rrequired_cf.make": "on", rrequired_siteId: "on" };
    expect(requesterLayoutFromForm((n) => form[n] ?? null, ["make"]).required).toEqual(["categoryId", "cf.make"]);
  });
});
