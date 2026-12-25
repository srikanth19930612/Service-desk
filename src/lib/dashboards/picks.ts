// Phase 437: what a chart's title counts by ("Open requests by technician" can count by priority
// instead), chosen in the widget's menu and kept in the address. Pure: the page, the widgets and
// the tests share it.

export const DIMENSIONS = {
  technician: "technician",
  priority: "priority",
  mode: "mode",
  level: "level",
  category: "category",
  group: "group",
} as const;
export type Dimension = keyof typeof DIMENSIONS;

/** Per picker (its name in the address): what it offers, the standard choice first. */
export const PICKS = {
  /** The table of open, on hold and overdue requests. */
  counts: ["technician", "priority", "mode", "level", "category"],
  /** The chart of open requests by mode. */
  open: ["mode", "category", "level"],
  /** The chart of requests that missed a target. */
  sla: ["technician", "priority", "category", "level", "group"],
} as const satisfies Record<string, readonly Dimension[]>;
export type PickKey = keyof typeof PICKS;
export type Picks = Record<PickKey, Dimension>;

/** The address parameters of the choices made inside widgets; the filters' form carries them along. */
export const WIDGET_PARAMS = ["trend", "heat", "counts", "open", "sla"] as const;

const chosen = (key: PickKey, raw: unknown): Dimension => (PICKS[key] as readonly Dimension[]).find((d) => d === raw) ?? PICKS[key][0];

/** The choices in the address; anything a picker does not offer reads as its standard one. */
export function picksIn(sp: Record<string, unknown>): Picks {
  return { counts: chosen("counts", sp.counts), open: chosen("open", sp.open), sla: chosen("sla", sp.sla) };
}

/** The widget choices that are in the address, for its links and forms; the standard ones are left out. */
export function widgetParams(sp: Record<string, unknown>): Record<string, string> {
  const picks = picksIn(sp);
  const out: Record<string, string> = {};
  if (typeof sp.trend === "string" && /^[a-z-]{1,20}$/.test(sp.trend) && sp.trend !== "last-week") out.trend = sp.trend;
  if (sp.heat === "raised") out.heat = "raised";
  for (const key of Object.keys(PICKS) as PickKey[]) if (picks[key] !== PICKS[key][0]) out[key] = picks[key];
  return out;
}
