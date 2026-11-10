import { describe, expect, it } from "vitest";
import { applyCustomValues, diffCustomValues, formatCustomValue, readCustomInput, type CustomFieldDef } from "./custom-fields";

const def = (d: Partial<CustomFieldDef> & Pick<CustomFieldDef, "key" | "type">): CustomFieldDef => ({
  label: d.key,
  options: [],
  required: false,
  showInPortal: false,
  isActive: true,
  ...d,
});

const DEFS = [
  def({ key: "asset_tag", type: "TEXT", required: true }),
  def({ key: "floor", type: "NUMBER", showInPortal: true }),
  def({ key: "needed_by", type: "DATE", showInPortal: true }),
  def({ key: "os", type: "SELECT", options: [{ key: "win", label: "Windows" }, { key: "mac", label: "macOS" }], showInPortal: true }),
  def({ key: "apps", type: "MULTI_SELECT", options: [{ key: "office", label: "Office" }, { key: "vpn", label: "VPN" }] }),
  def({ key: "vip", type: "CHECKBOX" }),
  def({ key: "retired", type: "TEXT", isActive: false }),
];

describe("applyCustomValues", () => {
  it("validates each type and keys errors by cf.<key>", () => {
    const { values, errors } = applyCustomValues(
      DEFS,
      { asset_tag: " AST-9 ", floor: "3", needed_by: "2026-02-30", os: "linux", apps: ["office", "office", "vpn"], vip: "on" },
      { audience: "console" },
    );
    expect(values).toEqual({ asset_tag: "AST-9", floor: 3, apps: ["office", "vpn"], vip: true });
    expect(errors).toEqual({ "cf.needed_by": ["Pick a date."], "cf.os": ["Choose from the list."] });
  });

  it("enforces required fields for technicians and clears emptied values", () => {
    const { values, errors } = applyCustomValues(DEFS, { floor: "" }, { audience: "console", existing: { floor: 2, asset_tag: "A" } });
    expect(values).toEqual({});
    expect(errors).toEqual({ "cf.asset_tag": ["Required."] });
  });

  it("ignores technician-only fields posted from the portal and keeps their stored value", () => {
    const { values, errors } = applyCustomValues(DEFS, { asset_tag: "hacked", vip: "on", floor: "4" }, { audience: "portal", existing: { asset_tag: "AST-1" } });
    expect(values).toEqual({ asset_tag: "AST-1", floor: 4 });
    expect(errors).toEqual({});
  });

  it("lets automation set only the keys it names, with nothing required", () => {
    const { values, errors } = applyCustomValues(DEFS, { os: "mac" }, { audience: "system", existing: { floor: 1 } });
    expect(values).toEqual({ floor: 1, os: "mac" });
    expect(errors).toEqual({});
  });

  it("applies template or rule overrides", () => {
    const hidden = applyCustomValues(DEFS, {}, { audience: "console", overrides: { hidden: new Set(["asset_tag"]) } });
    expect(hidden.errors).toEqual({});
    const required = applyCustomValues(DEFS, { asset_tag: "x" }, { audience: "console", overrides: { required: new Set(["vip"]) } });
    expect(required.errors).toEqual({ "cf.vip": ["Tick this box."] });
    const optional = applyCustomValues(DEFS, {}, { audience: "console", overrides: { optional: new Set(["asset_tag"]) } });
    expect(optional.errors).toEqual({});
  });

  it("never touches inactive fields", () => {
    const { values } = applyCustomValues(DEFS, { asset_tag: "a", retired: "new" }, { audience: "console", existing: { retired: "old" } });
    expect(values.retired).toBe("old");
  });
});

describe("display helpers", () => {
  it("reads cf.<key> form entries", () => {
    expect(readCustomInput({ subject: "x", "cf.os": "win", "cf.apps": ["vpn"] })).toEqual({ os: "win", apps: ["vpn"] });
  });

  it("formats option labels and records readable history", () => {
    expect(formatCustomValue(DEFS[4], ["office", "vpn"])).toBe("Office, VPN");
    expect(formatCustomValue(DEFS[5], true)).toBe("Yes");
    expect(diffCustomValues(DEFS, { os: "win" }, { os: "mac", floor: 2 })).toEqual([
      { field: "cf.floor", label: "floor", from: null, to: "2" },
      { field: "cf.os", label: "os", from: "Windows", to: "macOS" },
    ]);
  });
});
