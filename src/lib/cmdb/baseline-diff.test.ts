import { describe, expect, it } from "vitest";
import {
  compareBaselines,
  compareFields,
  compareRelationships,
  describeCondition,
  readFields,
  relKey,
  snapshotFields,
  snapshotRelationships,
  typeAndAbove,
  typeAndBelow,
  type CapturedCi,
  type CiForSnapshot,
  type SnapField,
} from "./baseline-diff";

const ci = (over: Partial<CiForSnapshot> = {}): CiForSnapshot => ({
  name: "web-01",
  description: null,
  ciType: { id: "t-server", name: "Server" },
  state: { id: "s-op", name: "Operational" },
  owner: { id: "u1", name: "Asha" },
  managedBy: null,
  site: { id: "site-1", name: "Chennai" },
  asset: null,
  customFields: {},
  ...over,
});

const types = new Map([
  ["t-hw", "Hardware"],
  ["t-server", "Server"],
]);

describe("snapshotFields", () => {
  it("keeps ids to compare and names to show, and puts each additional field under its type", () => {
    const fields = snapshotFields(ci({ customFields: { ram: 16, os: "linux" } }), [
      { key: "ram", label: "RAM (GB)", type: "NUMBER", options: null, ciTypeId: "t-hw" },
      { key: "os", label: "OS", type: "SELECT", options: [{ key: "linux", label: "Linux" }], ciTypeId: "t-server" },
      { key: "rack", label: "Rack", type: "TEXT", options: null, ciTypeId: "t-server" },
    ], types);
    const by = new Map(fields.map((f) => [f.key, f]));
    expect(by.get("state")).toMatchObject({ section: "CMDB", raw: "s-op", text: "Operational" });
    expect(by.get("owner")).toMatchObject({ raw: "u1", text: "Asha" });
    expect(by.get("managedBy")).toMatchObject({ raw: "", text: "" });
    expect(by.get("cf.ram")).toMatchObject({ section: "Hardware", raw: "16", text: "16" });
    expect(by.get("cf.os")).toMatchObject({ section: "Server", raw: '"linux"', text: "Linux" });
    expect(by.get("cf.rack")).toMatchObject({ raw: "", text: "" });
  });
});

describe("compareFields", () => {
  const f = (key: string, raw: string, text = raw, section = "CMDB"): SnapField => ({ key, label: key, section, raw, text });

  it("compares the stored values, so a renamed state is not a change", () => {
    const rows = compareFields([f("state", "s-op", "Operational")], [f("state", "s-op", "In service")]);
    expect(rows).toEqual([{ key: "state", label: "state", section: "CMDB", before: "Operational", after: "In service", changed: false }]);
  });

  it("marks changes, shows a field only one side has, and keeps sections together", () => {
    const before = [f("name", "a"), f("cf.ram", "8", "8", "Hardware"), f("cf.old", "x", "x", "Old type")];
    const after = [f("name", "b"), f("cf.ram", "8", "8", "Hardware"), f("site", "s1", "Chennai")];
    const rows = compareFields(before, after);
    expect(rows.map((r) => [r.key, r.changed])).toEqual([
      ["name", true],
      ["site", true],
      ["cf.ram", false],
      ["cf.old", true],
    ]);
    expect(rows.find((r) => r.key === "cf.old")).toMatchObject({ before: "x", after: "" });
  });
});

describe("relationships", () => {
  const rel = (fromId: string, toId: string, typeId = "runs") => ({
    fromId,
    toId,
    typeId,
    type: { name: "Runs on", inverseName: "Hosts" },
    from: { name: fromId.toUpperCase() },
    to: { name: toId.toUpperCase() },
  });

  it("reads each relationship from the CI's side", () => {
    const snap = snapshotRelationships("app", [rel("app", "srv"), rel("db", "app")]);
    expect(snap).toEqual([
      { key: relKey("runs", "in", "db"), typeId: "runs", label: "Hosts", otherId: "db", otherName: "DB" },
      { key: relKey("runs", "out", "srv"), typeId: "runs", label: "Runs on", otherId: "srv", otherName: "SRV" },
    ]);
  });

  it("finds added and removed relationships by type, direction and other CI", () => {
    const before = snapshotRelationships("app", [rel("app", "srv"), rel("app", "old")]);
    const after = snapshotRelationships("app", [rel("app", "srv"), rel("srv", "app")]);
    const { added, removed } = compareRelationships(before, after);
    expect(added.map((r) => r.key)).toEqual([relKey("runs", "in", "srv")]);
    expect(removed.map((r) => r.key)).toEqual([relKey("runs", "out", "old")]);
  });
});

describe("compareBaselines", () => {
  const cap = (ciId: string, name: string, state = "op"): CapturedCi => ({
    ciId,
    name,
    typeName: "Server",
    fields: [{ key: "state", label: "State", section: "CMDB", raw: state, text: state }],
    relationships: [],
  });

  it("sorts CIs into added, removed, changed and unchanged", () => {
    const r = compareBaselines([cap("1", "a"), cap("2", "b"), cap("3", "c")], [cap("2", "b"), cap("3", "c", "maint"), cap("4", "d")]);
    expect(r.added.map((c) => c.ciId)).toEqual(["4"]);
    expect(r.removed.map((c) => c.ciId)).toEqual(["1"]);
    expect(r.changed.map((c) => [c.ci.ciId, c.fields])).toEqual([["3", 1]]);
    expect(r.unchanged).toBe(1);
  });
});

describe("CI type trees", () => {
  const list = [
    { id: "hw", parentId: null },
    { id: "server", parentId: "hw" },
    { id: "vm", parentId: "server" },
    { id: "loop-a", parentId: "loop-b" },
    { id: "loop-b", parentId: "loop-a" },
  ];

  it("takes a type and every type under it", () => {
    expect(typeAndBelow(list, "hw").sort()).toEqual(["hw", "server", "vm"]);
    expect(typeAndBelow(list, "loop-a").sort()).toEqual(["loop-a", "loop-b"]);
  });

  it("walks up to the top, stopping at a loop", () => {
    const map = new Map(list.map((t) => [t.id, t]));
    expect(typeAndAbove(map, "vm")).toEqual(["vm", "server", "hw"]);
    expect(typeAndAbove(map, "loop-a")).toEqual(["loop-a", "loop-b"]);
  });
});

it("describes a block in words", () => {
  const names = { types: new Map([["t", "Server"]]), states: new Map([["s", "Operational"]]), sites: new Map<string, string>() };
  expect(describeCondition({ ciTypeId: "t", stateId: "s", nameContains: "web" }, names)).toBe("Server and the types under it, state Operational, name contains “web”");
});

it("drops malformed stored fields", () => {
  expect(readFields([{ key: "a", label: "A", section: "CMDB", raw: "1", text: "1" }, { key: "b" }, null, "x"])).toHaveLength(1);
  expect(readFields({})).toEqual([]);
});
