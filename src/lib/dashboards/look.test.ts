// Phase 378: a custom dashboard's width, background, and each widget's chart.
import { describe, expect, it } from "vitest";
import { DASHBOARD_KEYS, DASHBOARDS } from "@/lib/dashboard-layout";
import { widgetsFromForm } from "./editor-form";
import { parseInstances } from "./instances";
import { backgroundOf, BACKGROUNDS, CHART_DEFAULT, chartOf, chartOptions, lookClasses, widthOf } from "./look";

describe("a custom dashboard's look", () => {
  it("keeps only the known widths and tints", () => {
    expect(widthOf("fixed")).toBe("fixed");
    for (const v of ["fluid", "wide", "", null, 3]) expect(widthOf(v)).toBe("fluid");
    expect(backgroundOf("teal")).toBe("teal");
    for (const v of ["red", "bg-red-500", "constructor", "toString", undefined]) expect(backgroundOf(v), String(v)).toBe("none");
  });

  it("gives a fixed width a centred column, and a tint its padding", () => {
    expect(lookClasses("fluid", "none")).toBe("");
    expect(lookClasses("fixed", "none")).toContain("max-w-[75rem]");
    expect(lookClasses("fluid", "amber")).toBe(`${BACKGROUNDS.amber.className} rounded-2xl p-4`);
  });

  it("offers the chart switch on widgets of the dashboards only", () => {
    const keys = new Set(DASHBOARD_KEYS.flatMap((d) => DASHBOARDS[d].widgets.map((w) => w.key)));
    for (const k of Object.keys(CHART_DEFAULT)) expect(keys.has(k as never), k).toBe(true);
    // A part against its whole, or a series over time, is not a partition.
    for (const k of ["sla-violated", "unassigned-open", "received", "completed", "trend", "chg-approval-by-type"]) expect(CHART_DEFAULT[k as never], k).toBeUndefined();
  });

  it("keeps a widget's chart only where it offers one and it differs from its own", () => {
    expect(chartOf("by-mode", "bars")).toBe("bars");
    expect(chartOf("by-mode", "donut")).toBeUndefined();
    expect(chartOf("by-mode", "pie")).toBeUndefined();
    expect(chartOf("tiles", "bars")).toBeUndefined();
    // Phase 388: columns and tables on categories, lines and areas on days only.
    expect(chartOf("by-mode", "columns")).toBe("columns");
    expect(chartOf("by-mode", "table")).toBe("table");
    expect(chartOf("by-mode", "lines")).toBeUndefined();
    expect(chartOf("by-mode", "area")).toBeUndefined();
    expect(chartOf("received", "area")).toBe("area");
    expect(chartOf("received", "columns")).toBeUndefined();
    expect(chartOf("trend", "area")).toBeUndefined();
    expect(chartOf("trend", "table")).toBe("table");
    expect(chartOf("by-mode", "toString")).toBeUndefined();
    const out = parseInstances([
      { id: "wchart001", key: "by-priority", chart: "donut" },
      { id: "wchart002", key: "by-priority", chart: "bars" },
      { id: "wchart003", key: "tiles", chart: "donut" },
      { id: "wgroup001", kind: "group", title: "G", children: [{ id: "wchild001", key: "ast-by-state", chart: "bars" }] },
    ]);
    expect(out[0]).toEqual({ id: "wchart001", kind: "widget", key: "by-priority", size: "half", chart: "donut" });
    expect(out[1]).not.toHaveProperty("chart");
    expect(out[2]).not.toHaveProperty("chart");
    expect(out[3].kind === "group" && out[3].children[0].chart).toBe("bars");
  });

  it("reads each row's chart from the editor", () => {
    const form = (fields: [string, string][]) => (name: string) => fields.filter(([k]) => k === name).map(([, v]) => v);
    const { widgets } = widgetsFromForm(
      form([
        ["w", "wchart001"],
        ["key_wchart001", "by-mode"],
        ["chart_wchart001", "bars"],
        ["w", "wgroup001"],
        ["kind_wgroup001", "group"],
        ["title_wgroup001", "G"],
        ["c_wgroup001", "wchild001"],
        ["key_wchild001", "rel-by-stage"],
        ["chart_wchild001", "donut"],
      ]),
      "save",
    );
    expect(widgets[0]).toMatchObject({ key: "by-mode", chart: "bars" });
    expect(widgets[1].kind === "group" && widgets[1].children[0].chart).toBe("donut");
  });

  // Phase 406: open requests by category is a count by category; the inflow is three numbers.
  it("offers the chart switch on open requests by category, and none on the request inflow", () => {
    expect(chartOptions("by-category")).toEqual({ own: "donut", options: ["donut", "bars", "columns", "table"] });
    expect(chartOf("by-category", "table")).toBe("table");
    expect(chartOf("by-category", "donut")).toBeUndefined();
    expect(chartOf("by-category", "lines")).toBeUndefined();
    expect(chartOptions("inflow")).toBeNull();
    expect(chartOf("inflow", "bars")).toBeUndefined();
  });
});
