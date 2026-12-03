// Phase 315: the choices for a change's or release's downtime "CIs involved".
import { describe, expect, it } from "vitest";
import { ciChoiceLabel, downtimeCiChoices, heldCiNote } from "./downtime-cis";

const ci = (id: string, name: string, isDeleted = false) => ({ id, name, isDeleted });

describe("a downtime's CI choices", () => {
  it("are the record's CIs when the downtime covers only those", () => {
    const record = [ci("1", "Alpha"), ci("2", "Beta")];
    expect(downtimeCiChoices(record, [record[1]], "change")).toEqual([
      { id: "1", name: "Alpha", note: null },
      { id: "2", name: "Beta", note: null },
    ]);
  });

  it("add the downtime's CIs no longer the record's and those in the trash, marked, by name, once each", () => {
    const record = [ci("1", "Alpha")];
    const held = [ci("1", "Alpha"), ci("9", "Zeta"), ci("3", "Gamma", true), ci("9", "Zeta")];
    expect(downtimeCiChoices(record, held, "release")).toEqual([
      { id: "1", name: "Alpha", note: null },
      { id: "3", name: "Gamma", note: "in the trash" },
      { id: "9", name: "Zeta", note: "no longer this release's" },
    ]);
  });

  it("say the trash first for a CI both trashed and taken off", () => {
    expect(heldCiNote(ci("3", "Gamma", true), new Set(), "change")).toBe("in the trash");
    expect(heldCiNote(ci("4", "Delta"), new Set(), "change")).toBe("no longer this change's");
    expect(heldCiNote(ci("4", "Delta"), new Set(["4"]), "change")).toBeNull();
  });

  it("are labelled with their note", () => {
    expect(ciChoiceLabel({ name: "Gamma", note: "in the trash" })).toBe("Gamma (in the trash)");
    expect(ciChoiceLabel({ name: "Alpha", note: null })).toBe("Alpha");
  });

  it("are empty for a record without CIs and a new downtime", () => {
    expect(downtimeCiChoices([], [], "change")).toEqual([]);
  });
});
