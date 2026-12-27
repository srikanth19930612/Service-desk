// Runs a report for one person. Counts by a column use groupBy (exact); anything that needs
// row values (relations, averages, time buckets) reads at most ROW_CAP rows and says so when
// the cap is reached.
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { daysAgo, appTimeZone } from "@/lib/time";
import { bucketize } from "./buckets";
import { PERIODS, type ReportConfig } from "./config";
import { monthRange } from "./period";
import { resolveDataset, type Dataset, type GroupDef, type Row, type RunContext } from "./datasets";

export const ROW_CAP = 50_000;
export const TABLE_CAP = 2_000;

export type SummaryRow = { key: string; label: string; value: number; display: string };
export type ReportResult =
  | { kind: "summary"; groupLabel: string; measureLabel: string; rows: SummaryRow[]; total: number | null; partial: boolean }
  | {
      kind: "matrix";
      rowLabel: string;
      colLabel: string;
      rowKeys: { key: string; label: string }[];
      colKeys: { key: string; label: string }[];
      cells: Record<string, number>;
      partial: boolean;
    }
  | { kind: "timeseries"; dateLabel: string; interval: string; buckets: { key: string; label: string; value: number }[]; partial: boolean }
  | {
      kind: "tabular";
      headers: string[];
      long: boolean[];
      rows: { cells: (string | number | Date | null)[]; href: string; group?: string }[];
      partial: boolean;
      total: number;
      /** Grouped lists: the groups in order, with their record counts (rows are sorted by group). */
      groups?: { key: string; label: string; count: number }[];
      groupLabel?: string;
    };

export type RunOutcome = { ok: true; dataset: Dataset; result: ReportResult; zone: string; periodLabel: string } | { ok: false; error: string };

export const EMPTY = "∅";

async function labelsFor(g: GroupDef, keys: string[]) {
  const map = g.labels ? await g.labels(keys) : new Map<string, string>();
  return (k: string) => (k === EMPTY ? (g.empty ?? "None") : (map.get(k) ?? k));
}

const keyOf = (v: unknown) => (v === null || v === undefined || v === "" ? EMPTY : String(v));

export async function runReport(config: ReportConfig, user: CurrentUser): Promise<RunOutcome> {
  const ds = await resolveDataset(config.dataset);
  if (!ds) return { ok: false, error: "This report uses a data set that no longer exists." };
  const scope = ds.scope(user);
  if (!scope) return { ok: false, error: `You do not have access to ${ds.label.toLowerCase()}.` };

  const missing = (what: string, key: string | undefined) => `This report uses a ${what} ("${key}") that is no longer available. Edit and save it again.`;
  const group = config.groupBy ? ds.groups.find((g) => g.key === config.groupBy) : undefined;
  const group2 = config.groupBy2 ? ds.groups.find((g) => g.key === config.groupBy2) : undefined;
  const measure = config.measure === "count" ? null : ds.measures.find((m) => m.key === config.measure);
  if ((config.type === "summary" || config.type === "matrix") && !group) return { ok: false, error: missing("grouping", config.groupBy) };
  if (config.type === "matrix" && !config.groupBy2) return { ok: false, error: "A matrix report needs a second grouping for its columns. Choose one in \"Then by (matrix columns)\"." };
  if (config.type === "matrix" && !group2) return { ok: false, error: missing("grouping", config.groupBy2) };
  if (config.measure !== "count" && !measure) return { ok: false, error: missing("measure", config.measure) };
  const dateField = config.dateField ?? ds.dates[0]?.key;
  const date = ds.dates.find((d) => d.key === dateField);
  if (!date) return { ok: false, error: missing("date field", config.dateField) };
  for (const key of Object.keys(config.filters)) if (!ds.filters.some((f) => f.key === key)) return { ok: false, error: missing("filter", key) };
  const columns = (config.columns.length ? config.columns : ds.defaultColumns).map((k) => ds.columns.find((c) => c.key === k));
  if (config.type === "tabular" && columns.some((c) => !c)) return { ok: false, error: missing("column", config.columns.find((k) => !ds.columns.some((c) => c.key === k))) };

  const drills = config.drill.map((d) => ({ g: ds.groups.find((x) => x.key === d.group), key: d.key }));
  if (drills.some((d) => !d.g)) return { ok: false, error: missing("grouping", config.drill.find((d) => !ds.groups.some((g) => g.key === d.group))?.group) };

  const days = PERIODS[config.period];
  // Phase 424: a calendar month, in the desk's time zone (the first site's, as the report's dates are shown).
  const month = typeof days === "string" ? monthRange(days, (await db.site.findFirst({ orderBy: { createdAt: "asc" }, select: { timeZone: true } }))?.timeZone ?? appTimeZone()) : null;
  const since = month ? month.since : typeof days === "number" ? daysAgo(days) : null;
  const until = month && month.until.getTime() < Date.now() ? month.until : null;
  const where = {
    AND: [
      scope,
      since ? { [date.key]: { gte: since, ...(until ? { lt: until } : {}) } } : {},
      ...Object.entries(config.filters)
        .filter(([, values]) => values.length)
        .map(([key, values]) => ds.filters.find((f) => f.key === key)!.where(values)),
    ],
  };
  const [requests, itsm, solutions, site] = await Promise.all([
    getSetting("requests"),
    getSetting("itsm"),
    getSetting("solutions"),
    db.site.findFirst({ orderBy: { createdAt: "asc" }, select: { timeZone: true } }),
  ]);
  const ctx: RunContext = { requests, itsm, solutionPrefix: solutions.prefix, zone: site?.timeZone ?? appTimeZone() };
  const periodLabel = `${date.label}: ${month ? month.label : days === null ? "any time" : `last ${days} days`}`;
  const model = ds.delegate();
  const done = (result: ReportResult): RunOutcome => ({ ok: true, dataset: ds, result, zone: ctx.zone, periodLabel });

  // Drill-down: the records behind one row or cell, as a table with the data set's columns.
  // Groups on a column filter in the database; derived groups (relations, buckets) are matched
  // on the rows read, within ROW_CAP.
  if (drills.length) {
    const cols = ds.defaultColumns.map((k) => ds.columns.find((c) => c.key === k)!).filter(Boolean);
    const byColumn = drills.filter((d) => d.g!.column).map((d) => ({ [d.g!.column!]: d.key === EMPTY ? null : d.g!.boolean ? d.key === "true" : d.key }));
    const byRead = drills.filter((d) => !d.g!.column);
    const w = { AND: [where, ...byColumn] };
    const select = Object.assign({}, ds.hrefSelect, ...cols.map((c) => c.select), ...byRead.map((d) => d.g!.select ?? {}));
    const orderBy = { [date.key]: "desc" };
    let rows: Row[];
    let total: number;
    let partial: boolean;
    if (!byRead.length) {
      [rows, total] = await Promise.all([model.findMany({ where: w, select, orderBy, take: TABLE_CAP }), model.count({ where: w })]);
      partial = total > TABLE_CAP;
    } else {
      const fetched = await model.findMany({ where: w, select, orderBy, take: ROW_CAP + 1 });
      const matched = fetched.slice(0, ROW_CAP).filter((r) => byRead.every((d) => keyOf(d.g!.read!(r)) === d.key));
      rows = matched.slice(0, TABLE_CAP);
      total = matched.length;
      partial = fetched.length > ROW_CAP || matched.length > TABLE_CAP;
    }
    return done({ kind: "tabular", headers: cols.map((c) => c.label), long: cols.map((c) => Boolean(c.long)), rows: rows.map((r) => ({ cells: cols.map((c) => c.read(r, ctx)), href: ds.href(r) })), partial, total });
  }

  // Time series: count rows per bucket of the date field.
  if (config.type === "timeseries") {
    const rows = await model.findMany({ where, select: { [date.key]: true }, take: ROW_CAP + 1 });
    const partial = rows.length > ROW_CAP;
    // Rows without this date (not resolved yet, say) are not counted.
    const dates = rows.slice(0, ROW_CAP).map((r) => r[date.key]).filter((d): d is Date => d instanceof Date);
    return done({ kind: "timeseries", dateLabel: date.label, interval: config.interval, buckets: bucketize(dates, config.interval, ctx.zone, since ?? undefined, since ? (until ? new Date(until.getTime() - 1) : new Date()) : undefined), partial });
  }

  // Table of records, optionally listed under a grouping (the reference's grouped list).
  if (config.type === "tabular") {
    const listGroup = config.listGroupBy ? ds.groups.find((g) => g.key === config.listGroupBy) : undefined;
    if (config.listGroupBy && !listGroup) return { ok: false, error: missing("grouping", config.listGroupBy) };
    const groupSelect = listGroup ? (listGroup.column ? { [listGroup.column]: true } : listGroup.select) : {};
    const select = Object.assign({}, ds.hrefSelect, groupSelect, ...columns.map((c) => c!.select));
    const [rows, total] = await Promise.all([model.findMany({ where, select, orderBy: { [date.key]: "desc" }, take: TABLE_CAP }), model.count({ where })]);
    const out = rows.map((r) => ({
      cells: columns.map((c) => c!.read(r, ctx)),
      href: ds.href(r),
      ...(listGroup ? { group: listGroup.column ? keyOf(r[listGroup.column]) : keyOf(listGroup.read!(r)) } : {}),
    }));
    let groups: { key: string; label: string; count: number }[] | undefined;
    if (listGroup) {
      const keys = [...new Set(out.map((r) => r.group!))];
      const label = await labelsFor(listGroup, keys);
      // Groups by name, records without a value last; each keeps its newest-first records.
      groups = keys
        .map((k) => ({ key: k, label: label(k), count: out.filter((r) => r.group === k).length }))
        .sort((a, b) => (a.key === EMPTY ? 1 : b.key === EMPTY ? -1 : a.label.localeCompare(b.label)));
      const at = new Map(groups.map((g, i) => [g.key, i]));
      out.sort((a, b) => at.get(a.group!)! - at.get(b.group!)!);
    }
    return done({
      kind: "tabular",
      headers: columns.map((c) => c!.label),
      long: columns.map((c) => Boolean(c!.long)),
      rows: out,
      partial: total > TABLE_CAP,
      total,
      ...(listGroup ? { groups, groupLabel: listGroup.label } : {}),
    });
  }

  // Summary and matrix. Exact counts by column when possible.
  const g1 = group!;
  if (config.type === "summary" && !measure && g1.column) {
    const rows = await model.groupBy({ by: [g1.column], where, _count: { _all: true } });
    const label = await labelsFor(g1, rows.map((r) => keyOf(r[g1.column!])));
    const out = rows.map((r) => {
      const n = (r._count as { _all: number })._all;
      return { key: keyOf(r[g1.column!]), label: label(keyOf(r[g1.column!])), value: n, display: String(n) };
    });
    out.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
    return done({ kind: "summary", groupLabel: g1.label, measureLabel: "Count", rows: out, total: out.reduce((s, r) => s + r.value, 0), partial: false });
  }
  if (config.type === "matrix" && group2!.column && g1.column && !measure) {
    const rows = await model.groupBy({ by: [g1.column, group2!.column], where, _count: { _all: true } });
    const rk = [...new Set(rows.map((r) => keyOf(r[g1.column!])))];
    const ck = [...new Set(rows.map((r) => keyOf(r[group2!.column!])))];
    const [l1, l2] = await Promise.all([labelsFor(g1, rk), labelsFor(group2!, ck)]);
    const cells: Record<string, number> = {};
    for (const r of rows) cells[`${keyOf(r[g1.column!])}|${keyOf(r[group2!.column!])}`] = (r._count as { _all: number })._all;
    const sortBy = (keys: string[], label: (k: string) => string, pos: 0 | 1) =>
      keys
        .map((k) => ({ key: k, label: label(k), n: Object.entries(cells).filter(([c]) => c.split("|")[pos] === k).reduce((s, [, v]) => s + v, 0) }))
        .sort((a, b) => b.n - a.n)
        .map(({ key, label }) => ({ key, label }));
    return done({ kind: "matrix", rowLabel: g1.label, colLabel: group2!.label, rowKeys: sortBy(rk, l1, 0), colKeys: sortBy(ck, l2, 1), cells, partial: false });
  }

  // Row-based: relation groups or averages / sums.
  const readGroup = (g: GroupDef) => (r: Row) => (g.column ? keyOf(r[g.column]) : keyOf(g.read!(r)));
  const select = Object.assign(
    { id: true },
    g1.column ? { [g1.column]: true } : g1.select,
    group2 ? (group2.column ? { [group2.column]: true } : group2.select) : {},
    measure?.select ?? {},
  );
  const fetched = await model.findMany({ where, select, take: ROW_CAP + 1 });
  const partial = fetched.length > ROW_CAP;
  const rows = fetched.slice(0, ROW_CAP);
  const r1 = readGroup(g1);
  if (config.type === "matrix") {
    const r2 = readGroup(group2!);
    const cells: Record<string, number> = {};
    for (const r of rows) cells[`${r1(r)}|${r2(r)}`] = (cells[`${r1(r)}|${r2(r)}`] ?? 0) + 1;
    const rk = [...new Set(rows.map(r1))];
    const ck = [...new Set(rows.map(r2))];
    const [l1, l2] = await Promise.all([labelsFor(g1, rk), labelsFor(group2!, ck)]);
    return done({
      kind: "matrix",
      rowLabel: g1.label,
      colLabel: group2!.label,
      rowKeys: rk.map((k) => ({ key: k, label: l1(k) })).sort((a, b) => a.label.localeCompare(b.label)),
      colKeys: ck.map((k) => ({ key: k, label: l2(k) })).sort((a, b) => a.label.localeCompare(b.label)),
      cells,
      partial,
    });
  }
  const acc = new Map<string, { n: number; sum: number; count: number }>();
  for (const r of rows) {
    const k = r1(r);
    const a = acc.get(k) ?? { n: 0, sum: 0, count: 0 };
    a.n++;
    if (measure) {
      const v = measure.read(r);
      if (v !== null && Number.isFinite(v)) {
        a.sum += v;
        a.count++;
      }
    }
    acc.set(k, a);
  }
  const label = await labelsFor(g1, [...acc.keys()]);
  const out: SummaryRow[] = [...acc.entries()]
    .map(([k, a]) => {
      const value = !measure ? a.n : measure.agg === "sum" ? a.sum : a.count ? a.sum / a.count : NaN;
      return { key: k, label: label(k), value, display: Number.isNaN(value) ? "No data" : measure ? measure.format(value) : String(value) };
    })
    .sort((a, b) => (Number.isNaN(b.value) ? -1 : Number.isNaN(a.value) ? 1 : b.value - a.value) || a.label.localeCompare(b.label));
  return done({
    kind: "summary",
    groupLabel: g1.label,
    measureLabel: measure ? measure.label : "Count",
    rows: out,
    total: !measure ? rows.length : null,
    partial,
  });
}
