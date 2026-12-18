// Phase 374: custom dashboard widgets as instances, their addresses, and the editor's rows.
// Phase 375: links, notes and groups of widgets.
import { describe, expect, it } from "vitest";
import { widgetsFromForm } from "./editor-form";
import { arrangedInstances, arrangeItems, builtInWidgets, customIdOf, customKey, instanceSizes, instancesFromLayout, MAX_GROUP, MAX_WIDGETS, OWNER_OF, parseInstances, safeUrl, type Instance } from "./instances";

const form = (fields: [string, string][]) => (name: string) => fields.filter(([k]) => k === name).map(([, v]) => v);
/** A built-in widget's key, or another kind's name. */
const keyOf = (w: Instance) => (w.kind === "widget" ? w.key : w.kind);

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
    expect(out.map(keyOf)).toEqual(["tiles", "overdue", "rel-overview"]);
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
    expect(instancesFromLayout([{ key: "tiles", size: "full" }, { key: "overdue", size: "half" }]).map((w) => [w.kind, keyOf(w), w.size])).toEqual([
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
  const keys = (op: string, extra: [string, string][] = []) => widgetsFromForm(form([...rows, ...extra]), op).widgets.map(keyOf);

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

  it("keeps links to http and https addresses only, without a user name or password", () => {
    expect(safeUrl("https://status.example.com/board")).toBe("https://status.example.com/board");
    expect(safeUrl(" http://intranet.example/x?a=1 ")).toBe("http://intranet.example/x?a=1");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.example", "https://user:pw@x.example", "/relative", "", "https://", `https://x.example/${"a".repeat(600)}`]) {
      expect(safeUrl(bad), bad).toBeNull();
    }
  });

  it("keeps links, notes and groups, and drops the ones without what they need", () => {
    const out = parseInstances([
      { id: "wlink0001", kind: "url", title: "  Status\n page ", url: "https://status.example.com", size: "full" },
      { id: "wlink0002", kind: "url", title: "Bad", url: "javascript:alert(1)" },
      { id: "wnote0001", kind: "text", title: "", text: "Line one\r\nLine two<script>" },
      { id: "wnote0002", kind: "text", title: "Empty", text: "   " },
      { id: "wgrp00001", kind: "group", title: "Releases", children: [{ id: "wchild001", key: "rel-overview" }, { key: "nope" }, { kind: "url", url: "https://x.example" }, { id: "wchild001", key: "rel-by-stage" }] },
      { id: "wgrp00002", kind: "group", title: "Nothing", children: [{ key: "nope" }] },
    ]);
    expect(out.map(keyOf)).toEqual(["url", "text", "group"]);
    expect(out[0]).toEqual({ id: "wlink0001", kind: "url", title: "Status page", url: "https://status.example.com/", size: "full" });
    // Kept as plain text: the page shows it as text, never as markup.
    expect(out[1]).toMatchObject({ kind: "text", title: "Note", text: "Line one\nLine two<script>" });
    const group = out[2];
    expect(group.kind === "group" && group.children.map((c) => c.key)).toEqual(["rel-overview", "rel-by-stage"]);
    // Every id once across the dashboard, groups included.
    const ids = [...out.map((w) => w.id), ...builtInWidgets(out).map((w) => w.id)];
    expect(new Set(ids).size).toBe(ids.length);
    expect(builtInWidgets(out).map((w) => w.key)).toEqual(["rel-overview", "rel-by-stage"]);
  });

  it("adds links, notes and groups from the editor, and widgets to a group up to its limit", () => {
    const url = widgetsFromForm(form([["new_url_title", "Status"], ["new_url", "https://status.example.com"]]), "add-url");
    expect(url.widgets).toEqual([expect.objectContaining({ kind: "url", title: "Status", url: "https://status.example.com/" })]);
    expect(widgetsFromForm(form([["new_url", "javascript:alert(1)"]]), "add-url")).toMatchObject({ error: "url", widgets: [] });
    expect(widgetsFromForm(form([["new_text", "  "]]), "add-text")).toMatchObject({ error: "text", widgets: [] });
    expect(widgetsFromForm(form([["new_text_title", "Rota"], ["new_text", "Ann on call"]]), "add-text").widgets).toEqual([expect.objectContaining({ kind: "text", title: "Rota", text: "Ann on call" })]);

    const g = widgetsFromForm(form([["new_group_title", "Changes"], ["new_group_key", "chg-overview"]]), "add-group").widgets[0];
    expect(g).toMatchObject({ kind: "group", title: "Changes" });
    if (g.kind !== "group") throw new Error("not a group");
    const groupRows = (children: string[]): [string, string][] => [
      ["w", g.id],
      [`kind_${g.id}`, "group"],
      [`title_${g.id}`, "Changes"],
      ...children.flatMap((key, i): [string, string][] => [
        [`c_${g.id}`, `wchild${String(i).padStart(4, "0")}`],
        [`key_wchild${String(i).padStart(4, "0")}`, key],
      ]),
    ];
    const two = widgetsFromForm(form([...groupRows(["chg-overview"]), [`child_${g.id}`, "tiles"]]), `add-child:${g.id}`).widgets[0];
    expect(two.kind === "group" && two.children.map((c) => c.key)).toEqual(["chg-overview", "tiles"]);
    const fullGroup = Array.from({ length: MAX_GROUP }, () => "tiles");
    expect(widgetsFromForm(form([...groupRows(fullGroup), [`child_${g.id}`, "overdue"]]), `add-child:${g.id}`)).toMatchObject({ error: "group-full" });
    const fewer = widgetsFromForm(form(groupRows(["chg-overview", "tiles"])), `remove-child:${g.id}:wchild0000`).widgets[0];
    expect(fewer.kind === "group" && fewer.children.map((c) => c.key)).toEqual(["tiles"]);
    // The last widget out takes the group with it.
    expect(widgetsFromForm(form(groupRows(["chg-overview"])), `remove-child:${g.id}:wchild0000`).widgets).toEqual([]);
  });

  it("keeps the stored widgets when a link's address or a note's text is made invalid in place", () => {
    const link: [string, string][] = [["w", "wlink0001"], ["kind_wlink0001", "url"], ["title_wlink0001", "Status"], ["url_wlink0001", "javascript:alert(1)"]];
    expect(widgetsFromForm(form(link), "save")).toMatchObject({ error: "bad-url", keepStored: true });
    const note: [string, string][] = [["w", "wnote0001"], ["kind_wnote0001", "text"], ["title_wnote0001", "Rota"], ["text_wnote0001", " "]];
    expect(widgetsFromForm(form(note), "save")).toMatchObject({ error: "bad-text", keepStored: true });
    const fine: [string, string][] = [["w", "wlink0001"], ["kind_wlink0001", "url"], ["title_wlink0001", "New title"], ["url_wlink0001", "https://b.example"]];
    expect(widgetsFromForm(form(fine), "save")).toEqual({ widgets: [{ id: "wlink0001", kind: "url", title: "New title", url: "https://b.example/", size: "half" }] });
  });
});

describe("widths on custom dashboards (Phase 390)", () => {
  it("keeps the four widths, rows of numbers half at least, and a group as wide as its widgets allow", () => {
    const list = parseInstances([
      { id: "wthird01", key: "by-mode", size: "third" },
      { id: "wtiles01", key: "tiles", size: "third" },
      { id: "wtwo0001", key: "overdue", size: "twothirds" },
      { id: "wbad0001", key: "overdue", size: "huge" },
      { id: "wurl0001", kind: "url", url: "https://example.com", size: "third" },
      { id: "wtext001", kind: "text", text: "Hello", size: "third" },
      { id: "wrep0001", kind: "report", reportId: "c" + "a".repeat(24), size: "twothirds" },
      { id: "wgrp0001", kind: "group", title: "G", size: "third", children: [{ key: "by-mode" }, { key: "prb-overview" }] },
      { id: "wgrp0002", kind: "group", title: "H", size: "third", children: [{ key: "by-mode" }, { key: "overdue" }] },
    ]);
    expect(Object.fromEntries(list.map((i) => [i.id, i.size]))).toEqual({
      wthird01: "third",
      wtiles01: "half",
      wtwo0001: "twothirds",
      wbad0001: "half",
      wurl0001: "third",
      wtext001: "third",
      wrep0001: "twothirds",
      wgrp0001: "half",
      wgrp0002: "third",
    });
    const group = list.find((i) => i.id === "wgrp0001")!;
    expect(instanceSizes(group)).toEqual(["half", "twothirds", "full"]);
    expect(instanceSizes(list.find((i) => i.id === "wurl0001")!)).toEqual(["third", "half", "twothirds", "full"]);
  });

  it("adds a widget or report at the width chosen in the editor", () => {
    const all = (form: Record<string, string[]>) => (name: string) => form[name] ?? [];
    const added = widgetsFromForm(all({ add_key: ["by-mode"], add_size: ["third"] }), "add").widgets;
    expect(added.map((i) => i.size)).toEqual(["third"]);
    const tiles = widgetsFromForm(all({ add_key: ["tiles"], add_size: ["third"] }), "add").widgets;
    expect(tiles.map((i) => i.size)).toEqual(["half"]);
  });
});

describe("arranging a custom dashboard on Home (Phase 391)", () => {
  const stored: Instance[] = [
    { id: "wmode0001", kind: "widget", key: "by-mode", size: "half", chart: "bars" },
    { id: "wtiles001", kind: "widget", key: "tiles", size: "full" },
    { id: "wnote0001", kind: "text", title: "Read me", text: "Hello", size: "third" },
    { id: "wmode0002", kind: "widget", key: "by-mode", size: "third" },
  ];
  const known = new Set(stored.map((i) => i.id));
  const send = (list: unknown) => JSON.stringify(list);

  it("names each widget once, with its widths", () => {
    const items = arrangeItems(stored, new Map());
    expect(items.map((i) => i.label)).toEqual(["Open requests by mode", "My summary", "Read me", "Open requests by mode (2)"]);
    expect(items[1].sizes).toEqual(["half", "twothirds", "full"]);
    expect(items[2]).toMatchObject({ key: "wnote0001", size: "third" });
  });

  it("keeps each widget's own settings and takes only its place and width", () => {
    const out = arrangedInstances(stored, send([{ key: "wnote0001", size: "full" }, { key: "wtiles001", size: "third" }, { key: "wmode0001", size: "twothirds" }, { key: "wmode0002", size: "third" }]), known);
    expect(out).toEqual([
      { id: "wnote0001", kind: "text", title: "Read me", text: "Hello", size: "full" },
      // a row of numbers is half width at least
      { id: "wtiles001", kind: "widget", key: "tiles", size: "half" },
      { id: "wmode0001", kind: "widget", key: "by-mode", size: "twothirds", chart: "bars" },
      { id: "wmode0002", kind: "widget", key: "by-mode", size: "third" },
    ]);
  });

  it("removes what was left out, keeps what was added meanwhile, and drops unknown ids and repeats", () => {
    const added: Instance = { id: "wnew00001", kind: "widget", key: "overdue", size: "half" };
    const out = arrangedInstances([...stored, added], send([{ key: "wmode0002", size: "half" }, { key: "wzzz00001", size: "full" }, { key: "wmode0002", size: "full" }, { key: "wnote0001" }]), known);
    expect(out?.map((i) => [i.id, i.size])).toEqual([
      ["wmode0002", "half"],
      ["wnote0001", "half"],
      ["wnew00001", "half"],
    ]);
  });

  it("stores nothing for an empty or unreadable layout", () => {
    for (const json of ["[]", "", "not json", "{}", send([{ key: "wzzz00001" }]), send([1, null, "wmode0001"]), "[" + " ".repeat(20_001) + "]"]) {
      expect(arrangedInstances(stored, json, known), json.slice(0, 20)).toBeNull();
    }
  });
});
