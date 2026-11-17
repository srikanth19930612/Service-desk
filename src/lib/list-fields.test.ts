// Phase 215: a list's additional fields as columns to choose and as sort columns, shown and sorted
// as the record's page shows them.
import { describe, expect, it } from "vitest";
import { chooserColumns, chosenColumns, withColumns } from "./list-columns";
import { fieldColumns, fieldOf, fieldSorts, fieldSortValue, fieldText, isFieldColumnKey, sortedByField, type ListFieldDef } from "./list-fields";

const text: ListFieldDef = { key: "region", label: "Region", type: "TEXT", options: [] };
const pick: ListFieldDef = { key: "tier", label: "Tier", type: "SELECT", options: [{ key: "gold", label: "Gold" }, { key: "bronze", label: "Bronze" }] };
const count: ListFieldDef = { key: "seats", label: "Seats", type: "NUMBER", options: [] };
const ticked: ListFieldDef = { key: "urgent", label: "Urgent", type: "CHECKBOX", options: [] };
const many: ListFieldDef = { key: "areas", label: "Areas", type: "MULTI_SELECT", options: [{ key: "lab", label: "Lab" }, { key: "hq", label: "HQ" }] };

describe("the fields as columns and sorts", () => {
  it("are keyed cf.<key>, off until picked, after the list's own", () => {
    expect(fieldColumns([text, pick])).toEqual([
      { key: "cf.region", label: "Region", default: false },
      { key: "cf.tier", label: "Tier", default: false },
    ]);
    expect(fieldSorts([count])).toEqual({ "cf.seats": { label: "Seats", field: "cf.seats" } });
    expect(fieldOf([text, pick], "cf.tier")).toBe(pick);
    expect(fieldOf([text], "cf.gone")).toBeUndefined();
    expect(fieldOf([text], "region")).toBeUndefined();
    expect(isFieldColumnKey("cf.")).toBe(false);
  });

  it("can be chosen, kept in order, and drop out when switched off in Setup", () => {
    const extra = fieldColumns([text, pick]);
    expect(chosenColumns("problems", { problems: ["cf.tier", "status", "cf.nope"] }, extra).map((c) => c.key)).toEqual(["cf.tier", "status"]);
    // Without the fields offered (switched off), the stored choice keeps the rest.
    expect(chosenColumns("problems", { problems: ["cf.tier", "status"] }).map((c) => c.key)).toEqual(["status"]);
    expect(withColumns({}, "changes", ["cf.region", "owner"], extra)).toEqual({ changes: ["cf.region", "owner"] });
    expect(withColumns({}, "changes", ["cf.region"])).toEqual({ changes: [] });
    const rows = chooserColumns("problems", [], extra).map((c) => c.key);
    expect(rows.slice(-2)).toEqual(["cf.region", "cf.tier"]);
  });
});

describe("a record's field", () => {
  it("shows as its page shows it", () => {
    expect(fieldText(pick, { tier: "gold" })).toBe("Gold");
    expect(fieldText(many, { areas: ["hq", "lab"] })).toBe("HQ, Lab");
    expect(fieldText(ticked, { urgent: true })).toBe("Yes");
    expect(fieldText(text, {})).toBe("");
    expect(fieldText(text, "junk")).toBe("");
  });

  it("sorts by number, by the words shown, or not at all", () => {
    expect(fieldSortValue(count, { seats: 12 })).toBe(12);
    expect(fieldSortValue(count, { seats: "7" })).toBe(7);
    expect(fieldSortValue(count, { seats: "lots" })).toBeNull();
    expect(fieldSortValue(pick, { tier: "bronze" })).toBe("Bronze");
    expect(fieldSortValue(ticked, {})).toBeNull();
    expect(fieldSortValue(text, { region: "  " })).toBeNull();
  });

  it("puts records in the field's order, empty last whichever way", () => {
    const rows = [
      { id: "none", number: 9, customFields: {} },
      { id: "ten", number: 1, customFields: { seats: 10 } },
      { id: "nine", number: 2, customFields: { seats: 9 } },
    ];
    expect(sortedByField(count, "asc", rows)).toEqual(["nine", "ten", "none"]);
    expect(sortedByField(count, "desc", rows)).toEqual(["ten", "nine", "none"]);
    const tiers = [
      { id: "g", number: 1, customFields: { tier: "gold" } },
      { id: "b", number: 2, customFields: { tier: "bronze" } },
    ];
    // By the option's label (Bronze, Gold), not its key's place.
    expect(sortedByField(pick, "asc", tiers)).toEqual(["b", "g"]);
  });
});
