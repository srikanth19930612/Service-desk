// Saved report settings. Field names are checked against the dataset definitions in code
// (see datasets.ts); nothing from here is ever used as a raw database path.
import * as z from "zod";

// Phase 424: "thisMonth" and "lastMonth" are calendar months in the desk's time zone (see period.ts).
export const PERIODS = { "7d": 7, "30d": 30, "90d": 90, "365d": 365, thisMonth: "thisMonth", lastMonth: "lastMonth", all: null } as const;
export type PeriodKey = keyof typeof PERIODS;

export const ReportConfigSchema = z.object({
  dataset: z.string().min(1).max(40),
  type: z.enum(["summary", "matrix", "timeseries", "tabular"]),
  /** summary / matrix: rows. */
  groupBy: z.string().max(50).optional(),
  /** matrix: columns. */
  groupBy2: z.string().max(50).optional(),
  /** "count" or a dataset measure key. */
  measure: z.string().max(40).default("count"),
  /** timeseries bucket size. */
  interval: z.enum(["day", "week", "month"]).default("month"),
  /** tabular: the grouping the records are listed under (none: one plain list). */
  listGroupBy: z.string().max(50).optional(),
  /** tabular: column keys in order. */
  columns: z.array(z.string().max(50)).max(30).default([]),
  /** filter key -> chosen values (ids or enum keys). */
  filters: z.record(z.string().max(50), z.array(z.string().max(100)).max(100)).default({}),
  /** Date field the period applies to, and the period. */
  dateField: z.string().max(40).optional(),
  period: z.enum(["7d", "30d", "90d", "365d", "thisMonth", "lastMonth", "all"]).default("30d"),
  /** Drill-down: show the records behind one summary row or matrix cell (group key -> value). */
  drill: z
    .array(z.object({ group: z.string().max(50), key: z.string().max(200) }))
    .max(2)
    .default([]),
});
export type ReportConfig = z.infer<typeof ReportConfigSchema>;

/** Reads a config from a URL parameter (base64url JSON). Returns null when it is not valid. */
export function decodeConfig(param: string | undefined | null): ReportConfig | null {
  if (!param) return null;
  try {
    const json = JSON.parse(Buffer.from(param, "base64url").toString("utf8"));
    const r = ReportConfigSchema.safeParse(json);
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

export const encodeConfig = (c: ReportConfig) => Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
