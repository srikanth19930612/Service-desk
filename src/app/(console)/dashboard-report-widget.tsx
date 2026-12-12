// Phase 380: a saved report on a custom dashboard. It is run for the person looking at it, with
// their own rights and scope, every time the dashboard is drawn: only someone who may open the
// report (the reports view right, and the report is theirs or shared) sees it, whoever added it.
// It shows a compact form of the report (the first rows as bars, the periods as columns, the first
// records), with a link to the full report.
import Link from "next/link";
import type { CurrentUser } from "@/lib/auth/session";
import { mayOpenReport, type ReportRow } from "@/lib/dashboards/reports";
import { ReportConfigSchema, encodeConfig } from "@/lib/reports/config";
import { cellText } from "@/lib/reports/format";
import { EMPTY, runReport } from "@/lib/reports/run";
import { getSetting } from "@/lib/settings";
import { Bars, Columns, Frame, type FrameTarget } from "./dashboard-charts";

/** The rows or records a report widget shows at most; the full report has the rest. */
export const REPORT_WIDGET_ROWS = 8;
export const REPORT_NOT_AVAILABLE = "This report is not available to you.";

const muted = "text-[0.8125rem] text-sd-muted";

export async function ReportWidget({ user, report, frame }: { user: CurrentUser; report: ReportRow | undefined; frame: FrameTarget }) {
  // A report the person may not open shows nothing of it, not even its name.
  if (!mayOpenReport(user, report)) {
    return (
      <Frame title="Saved report" dashboard={frame}>
        <p className={muted}>{REPORT_NOT_AVAILABLE}</p>
      </Frame>
    );
  }
  const open = (
    <Link href={`/reports/${report.id}`} aria-label={`Open the report: ${report.name}`} className="mt-3 inline-block text-[0.8125rem] font-semibold text-indigo-700 hover:underline">
      Open the report
    </Link>
  );
  const parsed = ReportConfigSchema.safeParse(report.config);
  if (!parsed.success) {
    return (
      <Frame title={report.name} dashboard={frame}>
        <p className={muted}>This report&apos;s settings can no longer be read.</p>
        {open}
      </Frame>
    );
  }
  const config = parsed.data;
  const [outcome, settings] = await Promise.all([runReport(config, user), getSetting("reports")]);
  if (!outcome.ok) {
    return (
      <Frame title={report.name} dashboard={frame}>
        <p className={muted}>{outcome.error}</p>
        {open}
      </Frame>
    );
  }
  const { result, dataset, periodLabel, zone } = outcome;
  const text = (c: string | number | Date | null) => cellText(c, { ...settings, zone });
  const named = (r: { key: string; label: string }) => (r.key === EMPTY && settings.emptyValue ? settings.emptyValue : r.label);
  const links = !settings.disableLinks;
  // The same drill-down as the report's own rows: its records for one group value.
  const drill = (group: string | undefined) =>
    links && group ? (key: string) => `/reports/drill?c=${encodeConfig({ ...config, drill: [{ group, key }] })}` : undefined;
  let body: React.ReactNode;
  let count: string | null = null;
  switch (result.kind) {
    case "summary": {
      const rows = result.rows.slice(0, REPORT_WIDGET_ROWS).map((r) => ({ key: r.key, label: named(r), value: r.value }));
      body = rows.length ? <Bars label={report.name} rows={rows} href={drill(config.groupBy)} /> : <p className={muted}>Nothing matches.</p>;
      if (result.total !== null) count = `${result.total.toLocaleString("en-IN")} records`;
      if (result.rows.length > REPORT_WIDGET_ROWS) count = `${count ? `${count} · ` : ""}the first ${REPORT_WIDGET_ROWS} of ${result.rows.length} rows`;
      break;
    }
    case "matrix": {
      // Each row's total across the columns.
      const rows = result.rowKeys
        .map((r) => ({ key: r.key, label: named(r), value: result.colKeys.reduce((s, c) => s + (result.cells[`${r.key}|${c.key}`] ?? 0), 0) }))
        .slice(0, REPORT_WIDGET_ROWS);
      body = rows.length ? <Bars label={`${report.name}: ${result.rowLabel}, all ${result.colLabel.toLowerCase()} together`} rows={rows} href={drill(config.groupBy)} /> : <p className={muted}>Nothing matches.</p>;
      break;
    }
    case "timeseries": {
      const rows = result.buckets.map((b) => ({ key: b.key, label: b.label, value: b.value, title: `${b.label}: ${b.value}` }));
      body = rows.some((r) => r.value) ? <Columns label={report.name} rows={rows} tone="indigo" /> : <p className={muted}>Nothing matches.</p>;
      break;
    }
    case "tabular": {
      const rows = result.rows.slice(0, REPORT_WIDGET_ROWS);
      body = rows.length ? (
        <ul aria-label={report.name} className="divide-y divide-slate-100 text-[0.8125rem]">
          {rows.map((r, i) => (
            <li key={i} className="truncate py-1.5">
              {links ? (
                <Link href={r.href} className="text-indigo-700 hover:underline">
                  {text(r.cells[0] ?? null)}
                </Link>
              ) : (
                text(r.cells[0] ?? null)
              )}
              {r.cells.length > 1 && r.cells[1] != null ? <span className="text-sd-muted"> · {text(r.cells[1])}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className={muted}>Nothing matches.</p>
      );
      count = `${result.total.toLocaleString("en-IN")} records`;
      break;
    }
  }
  return (
    <Frame title={report.name} dashboard={frame}>
      <p className="mb-2 text-xs text-sd-muted">
        {dataset.label} · {periodLabel}
        {count ? ` · ${count}` : ""}
      </p>
      {body}
      {open}
    </Frame>
  );
}
