// Report settings <-> plain URL parameters for the builder form (pure).
import { ReportConfigSchema, type ReportConfig } from "./config";

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const many = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean);

export function configFromParams(sp: Params): ReportConfig | null {
  const filters: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(sp)) if (k.startsWith("f_") && many(v).length) filters[k.slice(2)] = many(v);
  const r = ReportConfigSchema.safeParse({
    dataset: one(sp.dataset),
    type: one(sp.type) ?? "summary",
    groupBy: one(sp.groupBy),
    groupBy2: one(sp.groupBy2),
    measure: one(sp.measure) ?? "count",
    interval: one(sp.interval) ?? "month",
    columns: many(sp.col),
    listGroupBy: one(sp.listGroupBy),
    filters,
    dateField: one(sp.dateField),
    period: one(sp.period) ?? "30d",
  });
  return r.success ? r.data : null;
}

export function paramsFromConfig(c: ReportConfig) {
  const p = new URLSearchParams({ dataset: c.dataset, type: c.type, measure: c.measure, interval: c.interval, period: c.period });
  if (c.groupBy) p.set("groupBy", c.groupBy);
  if (c.groupBy2) p.set("groupBy2", c.groupBy2);
  if (c.dateField) p.set("dateField", c.dateField);
  if (c.listGroupBy) p.set("listGroupBy", c.listGroupBy);
  for (const col of c.columns) p.append("col", col);
  for (const [k, values] of Object.entries(c.filters)) for (const v of values) p.append(`f_${k}`, v);
  return p.toString();
}
