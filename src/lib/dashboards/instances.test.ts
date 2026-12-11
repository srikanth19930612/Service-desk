// Phase 374: custom dashboard widgets as instances, their addresses, and the editor's rows.
import { describe, expect, it } from "vitest";
import { widgetsFromForm } from "./editor-form";
import { customIdOf, customKey, instancesFromLayout, MAX_WIDGETS, OWNER_OF, parseInstances } from "./instances";

const form = (fields: [string, string][]) => (name: string) => fields.filter(([k]) => k === name).map(([, v]) => v);

describe("custom dashboard widgets", () => {
  it("knows which built-in dashboard each widget belongs to", () => {
    expect(OWNER_OF.get("tiles")).toBe("helpdesk");
    expect(OWNER_OF.get("rel-overview")).toBe("releases");
    expect(OWNER_OF.get("nope")).toBeUndefined();
  });

  it("keeps known widgets, each id once, and gives new ids where missing or malformed", () => {
    const out = parseInstances([
      { id: "wabc1234", kind: "widget", key: "tiles", size: "full" },
      { id: "wabc1234", kind: "widget", key: "overdue" },
      { id: "bad id", key: "rel-overview", size: "huge" },
      { id: "wzzz9999", kind: "url", key: "tiles" },
      { id: "wyyy8888", key: "not-a-widget" },
      "junk",
      null,
    ]);
    expect(out.map((w) => w.key)).toEqual(["tiles", "overdue", "rel-overview"]);
    expect(out[0]).toEqual({ id: "wabc1234", kind: "widget", key: "tiles", size: "full" });
    expect(new Set(out.map((w) => w.id)).size).toBe(3);
    expect(out[1].id).toMatch(/^w[a-z0-9]{12}$/);
    expect(out[2].size).toBe("half");
    // The same widget may appear twice, as two instances.
    expect(parseInstances([{ key: "tiles" }, { key: "tiles" }])).toHaveLength(2);
  });

  it("reads anything that is not a list as no widgets, and keeps at most the limit", () => {
    expect(parseInstances(null)).toEqual([]);
    expect(parseInstances({ helpdesk: [] })).toEqual([]);
    expect(parseInstances(Array.from({ length: MAX_WIDGETS + 5 }, () => ({ key: "tiles" })))).toHaveLength(MAX_WIDGETS);
  });

  it("copies a built-in layout as instances", () => {
    expect(instancesFromLayout([{ key: "tiles", size: "full" }, { key: "overdue", size: "half" }]).map((w) => [w.kind, w.key, w.size])).toEqual([
      ["widget", "tiles", "full"],
      ["widget", "overdue", "half"],
    ]);
  });

  it("names a custom dashboard d:<id> in the address, and nothing else", () => {
    const id = "cmxiv9ug600hersp0ia7wwfyk";
    expect(customIdOf(customKey(id))).toBe(id);
    for (const v of ["helpdesk", "d:", "d:short", `d:${id}/x`, `D:${id}`, ["d:x"], undefined]) expect(customIdOf(v)).toBeNull();
  });
});

describe("the custom dashboard editor's rows", () => {
  const rows: [string, string][] = [
    ["w", "waaaaaa1"],
    ["key_waaaaaa1", "tiles"],
    ["size_waaaaaa1", "full"],
    ["w", "wbbbbbb2"],
    ["key_wbbbbbb2", "overdue"],
    ["size_wbbbbbb2", "half"],
    ["w", "wccccccc3"],
    ["key_wccccccc3", "rel-overview"],
  ];
  const keys = (op: string, extra: [string, string][] = []) => widgetsFromForm(form([...rows, ...extra]), op).widgets.map((w) => w.key);

  it("keeps the rows in order on save", () => {
    expect(keys("save")).toEqual(["tiles", "overdue", "rel-overview"]);
    expect(widgetsFromForm(form(rows), "save").widgets[0]).toEqual({ id: "waaaaaa1", kind: "widget", key: "tiles", size: "full" });
  });

  it("moves a row up or down, not past either end", () => {
    expect(keys("up:wbbbbbb2")).toEqual(["overdue", "tiles", "rel-overview"]);
    expect(keys("down:wbbbbbb2")).toEqual(["tiles", "rel-overview", "overdue"]);
    expect(keys("up:waaaaaa1")).toEqual(["tiles", "overdue", "rel-overview"]);
    expect(keys("down:wccccccc3")).toEqual(["tiles", "overdue", "rel-overview"]);
  });

  it("removes a row, and adds a known widget at the end", () => {
    expect(keys("remove:wbbbbbb2")).toEqual(["tiles", "rel-overview"]);
    const added = widgetsFromForm(form([...rows, ["add_key", "ctr-overview"], ["add_size", "full"]]), "add");
    expect(added.error).toBeUndefined();
    expect(added.widgets.at(-1)).toMatchObject({ key: "ctr-overview", size: "full" });
    expect(widgetsFromForm(form([...rows, ["add_key", "nope"]]), "add")).toMatchObject({ error: "widget" });
  });

  it("refuses to add past the limit", () => {
    const full: [string, string][] = Array.from({ length: MAX_WIDGETS }, (_, i) => [
      ["w", `wfull${String(i).padStart(4, "0")}`],
      [`key_wfull${String(i).padStart(4, "0")}`, "tiles"],
    ]).flat() as [string, string][];
    const out = widgetsFromForm(form([...full, ["add_key", "overdue"]]), "add");
    expect(out.error).toBe("full");
    expect(out.widgets).toHaveLength(MAX_WIDGETS);
  });
});
