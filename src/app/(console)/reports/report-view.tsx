import Link from "next/link";
import { Fragment } from "react";
import { DateTime } from "luxon";
import { BarChart, ColumnChart, MatrixTable } from "@/components/charts";
import { DownloadLink, Table, Td } from "@/components/ui";
import { encodeConfig, type ReportConfig } from "@/lib/reports/config";
import { cellText, columnKind, formatReportDate, type ReportLook } from "@/lib/reports/format";
import { EMPTY, TABLE_CAP, ROW_CAP, type RunOutcome } from "@/lib/reports/run";
import { getSetting } from "@/lib/settings";

/**
 * Renders a report result: chart, the same numbers as a table, and an export link. How it looks
 * (column widths, links, empty values, date formats) follows the Report settings.
 */
export async function ReportView({ outcome, config, title = "Report" }: { outcome: RunOutcome; config: ReportConfig; /** The report's name, for the printed page. */ title?: string }) {
  if (!outcome.ok) {
    return (
      <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
        {outcome.error}
      </p>
    );
  }
  const settings = await getSetting("reports");
  const { result, dataset, zone, periodLabel } = outcome;
  const look: ReportLook = { ...settings, zone };
  const links = !settings.disableLinks;
  // An empty group value reads as the Report settings say (its key stays, for the drill-down).
  const named = <T extends { key: string; label: string }>(r: T) => (r.key === EMPTY && settings.emptyValue ? { ...r, label: settings.emptyValue } : r);
  // Day and week buckets show their date in the grouping format.
  const bucket = (b: { key: string; label: string }) =>
    result.kind === "timeseries" && result.interval !== "month"
      ? `${result.interval === "week" ? "Week of " : ""}${formatReportDate(DateTime.fromISO(b.key, { zone }).toJSDate(), settings.groupDateFormat, zone)}`
      : b.label;
  // Drill-down: the same report narrowed to one group value, shown as its records.
  const drillHref = (pairs: { group: string; key: string }[]) => `/reports/drill?c=${encodeConfig({ ...config, drill: pairs })}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
        <span>
          {dataset.label} · {periodLabel}
          {result.kind === "timeseries" ? ` · grouped by ${result.interval} in ${zone}` : ""}
          {result.kind === "summary" && result.total !== null ? ` · ${result.total.toLocaleString("en-IN")} records` : ""}
        </span>
        <span className="flex items-center gap-3">
          <a href={`/print/reports?c=${encodeConfig(config)}&title=${encodeURIComponent(title)}`} target="_blank" rel="noopener" className="text-sm text-indigo-700 hover:underline">
            Print preview
          </a>
          <DownloadLink href={`/reports/export?c=${encodeConfig(config)}`}>
            Export CSV
          </DownloadLink>
        </span>
      </div>
      {"partial" in result && result.partial ? (
        <p role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {result.kind === "tabular"
            ? `Showing the newest ${TABLE_CAP.toLocaleString("en-IN")} of ${result.total.toLocaleString("en-IN")} records. Narrow the filters or export to see them all.`
            : `Only the first ${ROW_CAP.toLocaleString("en-IN")} records were counted, so these numbers are partial. Narrow the period or filters.`}
        </p>
      ) : null}

      {result.kind === "summary" ? (
        <>
          {result.rows.length ? (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-3">
              <BarChart items={result.rows.map(named)} valueLabel={result.measureLabel} />
              {result.rows.length > 20 ? <p className="mt-1 text-xs text-slate-500">The chart shows the top 20; the table has every row.</p> : null}
            </div>
          ) : null}
          <Table head={[result.groupLabel, result.measureLabel]} empty="Nothing matches.">
            {result.rows.map(named).map((r) => (
              <tr key={r.key}>
                <Td>
                  {config.groupBy && links ? (
                    <Link href={drillHref([{ group: config.groupBy, key: r.key }])} className="text-indigo-700 hover:underline">
                      {r.label}
                    </Link>
                  ) : (
                    r.label
                  )}
                </Td>
                <Td className="tabular-nums">{r.display}</Td>
              </tr>
            ))}
          </Table>
        </>
      ) : result.kind === "matrix" ? (
        result.rowKeys.length ? (
          <MatrixTable
            rowLabel={`${result.rowLabel} \\ ${result.colLabel}`}
            rows={result.rowKeys.map(named)}
            cols={result.colKeys.map(named)}
            cells={result.cells}
            cellSize={{ width: settings.cellWidth, height: settings.cellHeight }}
            cellHref={
              links && config.groupBy && config.groupBy2
                ? (rk, ck) =>
                    drillHref([
                      { group: config.groupBy!, key: rk },
                      { group: config.groupBy2!, key: ck },
                    ])
                : undefined
            }
          />
        ) : (
          <p className="text-sm text-slate-500">Nothing matches.</p>
        )
      ) : result.kind === "timeseries" ? (
        <>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-3">
            <ColumnChart buckets={result.buckets.map((b) => ({ ...b, label: bucket(b) }))} valueLabel={`Records by ${result.dateLabel.toLowerCase()} date`} />
          </div>
          <Table head={["Period", "Records"]} empty="Nothing matches.">
            {result.buckets.map((b) => (
              <tr key={b.key}>
                <Td>{bucket(b)}</Td>
                <Td className="tabular-nums">{b.value}</Td>
              </tr>
            ))}
          </Table>
        </>
      ) : (
        <Table
          head={result.headers.map((h, j) => (
            // Each column at least as wide as its kind's width in the Report settings.
            <span key={h} className="inline-block" style={{ minWidth: settings[columnKind(result.long[j], result.rows.map((r) => r.cells[j]))] }}>
              {h}
            </span>
          ))}
          empty="Nothing matches."
        >
          {result.rows.map((r, i) => (
            <Fragment key={i}>
              {/* A grouped list: a heading row where each group starts. */}
              {result.groups && (i === 0 || result.rows[i - 1].group !== r.group) ? (
                <tr className="bg-slate-50">
                  <td colSpan={result.headers.length} className="px-3 py-2 text-[0.8667rem] font-semibold text-sd-title">
                    {groupHeading(result, r.group!, settings.emptyValue)}
                  </td>
                </tr>
              ) : null}
              <tr>
              {r.cells.map((c, j) => (
                <Td key={j}>
                  {j === 0 && links ? (
                    <Link href={r.href} className="text-indigo-700 hover:underline">
                      {cellText(c, look)}
                    </Link>
                  ) : (
                    cellText(c, look)
                  )}
                </Td>
              ))}
              </tr>
            </Fragment>
          ))}
        </Table>
      )}
    </div>
  );
}

/** "Technician: Asha (12)": a group of a grouped list, its empty value as the Report settings say. */
function groupHeading(result: Extract<NonNullable<Extract<RunOutcome, { ok: true }>>["result"], { kind: "tabular" }>, key: string, emptyValue?: string) {
  const g = result.groups!.find((x) => x.key === key)!;
  return `${result.groupLabel}: ${key === EMPTY && emptyValue ? emptyValue : g.label} (${g.count})`;
}
