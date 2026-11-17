import { describe, expect, it } from "vitest";
import { colourValueOf, layoutOf } from "@/lib/maintenance/list";
import { colourApplies, colourColumnsOf, colourStyle, defaultRowColours, problemColourValue, readRowColourForm, releaseColourValue, requestColourValue, ROW_COLOUR_LISTS, rowColour, rowColourPath, rowColoursOf, templateViewLabel, withRowColours, type RowColourPrefs } from "@/lib/row-colours";
import { LIST_COLUMNS } from "@/lib/requests/list-column-defs";

const L = "maintenance.requests" as const;
const on = (over: Partial<RowColourPrefs> = {}): RowColourPrefs => ({ ...defaultRowColours(L), list: true, ...over });

describe("stored row colours", () => {
  it("start off, coloured by the list's first field", () => {
    expect(rowColoursOf(undefined, L)).toEqual({ list: false, template: false, by: "status", rules: [], fallback: null, columns: [], opacity: 100 });
    expect(rowColoursOf(null, "maintenance.changes").by).toBe("changeType");
    expect(rowColoursOf({}, "maintenance.tasks").by).toBe("priority");
  });

  it("drop what is malformed: other fields, bad colours, repeated values, unknown columns, odd opacity", () => {
    const saved = {
      [L]: {
        list: true,
        template: true,
        by: "changeType",
        rules: [{ value: "a", colour: "#ff0000" }, { value: "a", colour: "#00ff00" }, { value: "b", colour: "red" }, { value: "c", colour: "#0000ff" }, "x"],
        fallback: "javascript:alert(1)",
        columns: ["title", "nope", "title", "state"],
        opacity: 50.5,
      },
    };
    expect(rowColoursOf(saved, L)).toEqual({ list: true, template: true, by: "status", rules: [{ value: "a", colour: "#ff0000" }, { value: "c", colour: "#0000ff" }], fallback: null, columns: ["title", "state"], opacity: 100 });
  });

  it("keep the Template View switch off while the list's is off", () => {
    expect(rowColoursOf({ [L]: { list: false, template: true } }, L).template).toBe(false);
  });

  it("change one list and keep the others; null forgets it", () => {
    const first = withRowColours(undefined, L, on({ fallback: "#123456" }));
    const both = withRowColours(first, "maintenance.tasks", on({ by: "priority" }));
    expect(Object.keys(both).sort()).toEqual(["maintenance.requests", "maintenance.tasks"]);
    expect(both[L].fallback).toBe("#123456");
    expect(Object.keys(withRowColours(both, L, null))).toEqual(["maintenance.tasks"]);
    expect(Object.keys(withRowColours({ junk: 1, ...both }, L, null))).toEqual(["maintenance.tasks"]);
  });
});

describe("the editor's form", () => {
  const known = (field: string) => new Set(field === "priority" ? ["p1", "p2"] : ["s1", "s2"]);
  const form = (over: Partial<Parameters<typeof readRowColourForm>[1]> = {}) => ({ by: "priority", values: ["p1", "", "p2"], colours: ["#AA0000", "#000000", "#00aa00"], fallback: "", columns: ["title", "bogus"], opacity: "40", ...over });

  it("reads the colours per value, skipping rows left without a value", () => {
    expect(readRowColourForm(L, form(), known)).toEqual({
      ok: true,
      value: { by: "priority", rules: [{ value: "p1", colour: "#aa0000" }, { value: "p2", colour: "#00aa00" }], fallback: null, columns: ["title"], opacity: 40 },
    });
  });

  it("refuses a field the list does not offer, unknown or repeated values, bad colours and opacity", () => {
    const bad = (over: Parameters<typeof form>[0]) => {
      const r = readRowColourForm(L, form(over), known);
      return r.ok ? null : r.fieldErrors;
    };
    expect(bad({ by: "changeType" })?.by).toBeTruthy();
    expect(bad({ values: ["s1"] })?.rules).toEqual(["Choose a value from the list for each colour."]);
    expect(bad({ values: ["p1", "p1"], colours: ["#000000", "#111111"] })?.rules).toEqual(["Each value can have one colour only."]);
    expect(bad({ values: ["p1"], colours: ["red"] })?.rules).toEqual(["Pick a colour for each value."]);
    expect(bad({ fallback: "#12" })?.fallback).toBeTruthy();
    expect(bad({ opacity: "101" })?.opacity).toBeTruthy();
    expect(bad({ opacity: "4.5" })?.opacity).toBeTruthy();
    expect(bad({ opacity: "" })?.opacity).toBeTruthy();
  });

  it("takes a default colour and zero opacity", () => {
    const r = readRowColourForm(L, form({ fallback: "#ABCDEF", opacity: "0" }), known);
    expect(r.ok && [r.value.fallback, r.value.opacity]).toEqual(["#abcdef", 0]);
  });
});

describe("a row's colour", () => {
  const prefs = on({ by: "priority", rules: [{ value: "p1", colour: "#ff0000" }], fallback: "#00ff00" });

  it("is its value's colour, else the default colour", () => {
    expect(rowColour(prefs, "p1", "list")).toBe("#ff0000");
    expect(rowColour(prefs, "p2", "list")).toBe("#00ff00");
    expect(rowColour(prefs, null, "list")).toBe("#00ff00");
    expect(rowColour({ ...prefs, fallback: null }, null, "list")).toBeNull();
  });

  it("shows only where switched on", () => {
    expect(rowColour({ ...prefs, list: false }, "p1", "list")).toBeNull();
    expect(rowColour(prefs, "p1", "template")).toBeNull();
    expect(rowColour({ ...prefs, template: true }, "p1", "template")).toBe("#ff0000");
  });

  it("goes on the columns picked, or all of them", () => {
    expect(colourApplies(prefs, "state")).toBe(true);
    expect(colourApplies({ ...prefs, columns: ["title"] }, "state")).toBe(false);
    expect(colourApplies({ ...prefs, columns: ["title"] }, "title")).toBe(true);
  });

  it("is a background at the opacity, with readable text once it is strong", () => {
    expect(colourStyle("#f02a2a", 40)).toEqual({ backgroundColor: "rgba(240, 42, 42, 0.4)" });
    expect(colourStyle("#1e3a8a", 100)).toEqual({ backgroundColor: "rgba(30, 58, 138, 1)", color: "#ffffff" });
    expect(colourStyle("#fde68a", 80)).toEqual({ backgroundColor: "rgba(253, 230, 138, 0.8)", color: "#0f172a" });
  });

  it("can apply to each list's own columns", () => {
    expect(colourColumnsOf(L).map((c) => c.key).slice(0, 4)).toEqual(["select", "actions", "ref", "title"]);
    expect(colourColumnsOf("maintenance.changes").map((c) => c.label)).toContain("Change Type");
  });
});

describe("the request list's row colours (Phase 231)", () => {
  it("colour by the reference's three fields there, status first", () => {
    expect(ROW_COLOUR_LISTS.requests.map((f) => f.label)).toEqual(["Status", "Priority", "Category"]);
    expect(defaultRowColours("requests").by).toBe("status");
    expect(rowColoursOf({ requests: { by: "level", list: true } }, "requests").by).toBe("status");
  });

  it("apply to the box, the actions, ID, Subject and every column of the list", () => {
    const cols = colourColumnsOf("requests");
    expect(cols.slice(0, 4).map((c) => c.label)).toEqual(["Checkbox", "Actions", "ID", "Subject"]);
    expect(cols.slice(4).map((c) => c.key)).toEqual(LIST_COLUMNS.map((c) => c.key));
    expect(rowColoursOf({ requests: { columns: ["status", "totalCost", "worklogTimer", "nope"] } }, "requests").columns).toEqual(["status", "totalCost", "worklogTimer"]);
  });

  it("live on the request list, whose cards are its Template View", () => {
    expect(rowColourPath("requests")).toBe("/requests");
    expect(rowColourPath("maintenance.tasks")).toBe("/maintenance");
    expect(templateViewLabel("requests")).toBe("Row colours in Card view");
    expect(templateViewLabel("maintenance.requests")).toBe("Row colours in Template View");
  });

  it("colour a request by its own status, priority or category", () => {
    const r = { statusId: "open", priorityId: "high", categoryId: null };
    expect(["status", "priority", "category", "level"].map((by) => requestColourValue(r, by))).toEqual(["open", "high", null, null]);
  });

  it("are kept beside the maintenance lists' own", () => {
    const saved = withRowColours({ "maintenance.requests": { by: "priority", list: true } }, "requests", { ...defaultRowColours("requests"), list: true, by: "category" });
    expect(rowColoursOf(saved, "requests")).toMatchObject({ list: true, by: "category" });
    expect(rowColoursOf(saved, "maintenance.requests")).toMatchObject({ list: true, by: "priority" });
  });
});

describe("the problem and release lists' row colours (Phase 232)", () => {
  it("colour by the reference's fields there that we keep", () => {
    expect(ROW_COLOUR_LISTS.problems.map((f) => f.label)).toEqual(["Status", "Priority", "Category"]);
    expect(ROW_COLOUR_LISTS.releases.map((f) => f.label)).toEqual(["Stage", "Type", "Priority", "Impact", "Template", "Risk"]);
    expect(defaultRowColours("releases").by).toBe("stage");
    expect(rowColoursOf({ releases: { by: "workflow" } }, "releases").by).toBe("stage");
  });

  it("apply to the box, the actions, the ID, the title and the list's columns", () => {
    expect(colourColumnsOf("problems").slice(0, 4).map((c) => c.label)).toEqual(["Checkbox", "Actions", "Problem ID", "Title"]);
    expect(colourColumnsOf("releases").slice(0, 4).map((c) => c.label)).toEqual(["Checkbox", "Actions", "Release ID", "Title"]);
    expect(colourColumnsOf("releases").map((c) => c.key)).toEqual(expect.arrayContaining(["stage", "status", "engineer", "tasks"]));
    expect(rowColourPath("problems")).toBe("/problems");
    expect(templateViewLabel("releases")).toBe("Row colours in Template View");
  });

  it("colour a problem by its own status, priority or category", () => {
    const p = { status: "OPEN", priorityId: "high", categoryId: null };
    expect(["status", "priority", "category", "stage"].map((by) => problemColourValue(p, by))).toEqual(["OPEN", "high", null, null]);
  });

  it("colour a release by its stage, type, priority, impact, template or risk", () => {
    const r = { stage: "testing", typeId: "t", priorityId: null, impactId: "i", templateId: "tp", riskId: "r" };
    expect(["stage", "type", "priority", "impact", "template", "risk", "workflow", "toString"].map((by) => releaseColourValue(r, by))).toEqual(["testing", "t", null, "i", "tp", "r", null, null]);
  });
});

describe("the value a maintenance row is coloured by", () => {
  const s = { priorityId: "p", changeTypeId: "c", requestFields: { statusId: "s", categoryId: "", levelId: "l" } };
  it("is what the schedule itself sets", () => {
    expect(["priority", "changeType", "status", "category", "level", "other"].map((f) => colourValueOf(s, f))).toEqual(["p", "c", "s", null, "l", null]);
    expect(colourValueOf({ ...s, requestFields: null }, "status")).toBeNull();
  });
  it("and the list has the two layouts", () => {
    expect([layoutOf("template"), layoutOf("list"), layoutOf("x"), layoutOf(undefined)]).toEqual(["template", "list", "list", "list"]);
  });
});
