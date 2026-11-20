import { describe, expect, it } from "vitest";
import { withUnlistedFieldConfig, withUnlistedPlacements } from "./template-kept";

describe("a template's settings for additional fields the page did not list", () => {
  it("keeps the stored settings of fields not listed, and takes the posted ones for the rest", () => {
    const stored = { "cf.old": { hidden: true, required: false }, "cf.live": { hidden: false, required: true }, subject: { hidden: false, required: true } };
    expect(withUnlistedFieldConfig({ "cf.live": { hidden: true, required: false } }, stored, ["live"])).toEqual({
      "cf.old": { hidden: true, required: false },
      "cf.live": { hidden: true, required: false },
    });
    // A listed field left plain drops its setting; built-in ones come only from what was posted.
    expect(withUnlistedFieldConfig({}, stored, ["live"])).toEqual({ "cf.old": { hidden: true, required: false } });
  });
});

describe("a template's layout and the places of additional fields the page did not list", () => {
  const standard = { sections: [{ title: "", left: ["subject"], right: [] as string[] }] };
  const stored = {
    sections: [
      { title: "", left: ["subject", "cf.old"], right: [] },
      { title: "More", left: [], right: ["cf.live", "cf.gone"] },
    ],
  };

  it("puts them back in their section and column", () => {
    const saved = { sections: [{ title: "", left: ["subject"], right: [] }, { title: "More", left: ["cf.live"], right: [] }] };
    expect(withUnlistedPlacements(saved, standard, stored, ["live"])).toEqual({
      sections: [
        { title: "", left: ["subject", "cf.old"], right: [] },
        { title: "More", left: ["cf.live"], right: ["cf.gone"] },
      ],
    });
  });

  it("adds sections the posted layout lacks, and builds on the standard form when the page asked for it", () => {
    expect(withUnlistedPlacements(null, standard, stored, ["live"])).toEqual({
      sections: [
        { title: "", left: ["subject", "cf.old"], right: [] },
        { title: "", left: [], right: ["cf.gone"] },
      ],
    });
  });

  it("changes nothing when every field is listed or nothing was stored", () => {
    const saved = { sections: [{ title: "", left: ["subject"], right: [] }] };
    expect(withUnlistedPlacements(saved, standard, stored, ["live", "old", "gone"])).toBe(saved);
    expect(withUnlistedPlacements(null, standard, null, [])).toBeNull();
  });

  it("does not place a field twice", () => {
    const saved = { sections: [{ title: "", left: ["subject", "cf.old"], right: [] }] };
    expect(withUnlistedPlacements(saved, standard, { sections: [{ title: "", left: ["cf.old"], right: [] }] }, [])).toEqual(saved);
  });
});
