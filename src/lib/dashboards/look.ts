// Phase 378: how a custom dashboard looks: its width, its background, and the chart each widget
// that counts by category draws. Pure.
//
// The background is a soft tint behind the widgets; the widgets stay white, so their text and
// charts read as on any dashboard. Only these keys are kept: nothing a person types reaches a
// class name or a style.
import type { WidgetKey } from "@/lib/dashboard-layout";

export const WIDTHS = { fluid: "Fluid: the page's width", fixed: "Fixed: centred, at most 1,200 pixels" } as const;
export type DashboardWidth = keyof typeof WIDTHS;
export const widthOf = (v: unknown): DashboardWidth => (v === "fixed" ? "fixed" : "fluid");

/** The background tints, with their names and classes. */
export const BACKGROUNDS = {
  none: { label: "None", className: "" },
  slate: { label: "Grey", className: "bg-slate-200/70" },
  indigo: { label: "Indigo", className: "bg-indigo-100" },
  teal: { label: "Teal", className: "bg-teal-100" },
  amber: { label: "Amber", className: "bg-amber-100" },
  rose: { label: "Rose", className: "bg-rose-100" },
} as const;
export type DashboardBackground = keyof typeof BACKGROUNDS;
export const backgroundOf = (v: unknown): DashboardBackground => (typeof v === "string" && Object.hasOwn(BACKGROUNDS, v) ? (v as DashboardBackground) : "none");

/** The classes around a custom dashboard's widgets. */
export function lookClasses(width: DashboardWidth, background: DashboardBackground): string {
  const tint = BACKGROUNDS[background].className;
  return [width === "fixed" ? "mx-auto w-full max-w-[75rem]" : "", tint ? `${tint} rounded-2xl p-4` : ""].filter(Boolean).join(" ");
}

/**
 * Phase 388: columns and tables for counts by category; columns, lines, areas and tables for
 * counts per day. A line or an area joins its points, so it is offered on days only: across
 * categories with no order it would draw a trend that is not there.
 */
export type ChartKind = "donut" | "bars" | "columns" | "table" | "lines" | "area";
export const CHART_LABEL: Record<ChartKind, string> = { donut: "Donut", bars: "Bars", columns: "Columns", table: "Table", lines: "Line", area: "Area" };

/** Phase 388: the charts a count by category may be drawn as. */
export const PARTITION_CHARTS: readonly ChartKind[] = ["donut", "bars", "columns", "table"];

/**
 * Phase 388: the widgets that count per day, with the charts they offer (their own first). The
 * trend has three series: three overlapping areas would hide each other, so it offers lines and a
 * table only.
 */
export const SERIES_CHARTS: Partial<Record<WidgetKey, readonly ChartKind[]>> = {
  received: ["columns", "lines", "area", "table"],
  completed: ["bars", "columns", "lines", "area", "table"],
  trend: ["lines", "table"],
};

/**
 * The widgets that count records by one property (a partition), with the chart they draw unless
 * told otherwise. Only these offer the switch: a time series or a part against its whole would
 * read wrongly as a donut.
 */
export const CHART_DEFAULT: Partial<Record<WidgetKey, ChartKind>> = {
  "by-priority": "bars",
  "by-mode": "donut",
  // Phase 406.
  "by-category": "donut",
  "prb-by-category": "donut",
  "prb-by-impact": "donut",
  "prb-by-urgency": "donut",
  "prb-by-priority": "donut",
  "prb-by-closure": "donut",
  "prb-by-technician": "bars",
  "chg-by-impact": "donut",
  "chg-by-priority": "donut",
  "chg-by-category": "donut",
  "chg-by-type": "donut",
  "chg-by-stage": "bars",
  "ast-by-site": "bars",
  "ast-by-state": "donut",
  "ast-by-type": "bars",
  "prj-by-type": "donut",
  "prj-by-status": "donut",
  "prj-by-priority": "donut",
  "rel-by-stage": "bars",
  "rel-by-status": "donut",
  "rel-by-type": "donut",
  "rel-by-priority": "donut",
  "rel-by-manager": "bars",
  "pur-by-status": "bars",
  "pur-by-vendor": "donut",
  "pur-by-cost-center": "donut",
  "ctr-by-type": "donut",
  "ctr-by-vendor": "donut",
  "cmdb-by-type": "bars",
  "cmdb-by-state": "donut",
  "cmdb-by-site": "donut",
  "sw-compliance": "bars",
  "sw-by-category": "donut",
};

/**
 * Phase 388: the charts a widget offers, its own first; none for a widget without the switch
 * (counters, lists, a part against its whole).
 */
export function chartOptions(key: string): { own: ChartKind; options: readonly ChartKind[] } | null {
  const series = SERIES_CHARTS[key as WidgetKey];
  if (series) return { own: series[0], options: series };
  const own = CHART_DEFAULT[key as WidgetKey];
  return own ? { own, options: PARTITION_CHARTS } : null;
}

/** A widget's chart as stored: one it offers, other than its own default; anything else is none. */
export function chartOf(key: string, v: unknown): ChartKind | undefined {
  const offered = chartOptions(key);
  return offered && typeof v === "string" && offered.options.includes(v as ChartKind) && v !== offered.own ? (v as ChartKind) : undefined;
}
