import Link from "next/link";
import { BarChart, ColumnChart, MatrixTable } from "@/components/charts";
import { ButtonLink, Table, Td } from "@/components/ui";
import { encodeConfig, type ReportConfig } from "@/lib/reports/config";
import { TABLE_CAP, ROW_CAP, type RunOutcome } from "@/lib/reports/run";
import { formatDateTime } from "@/lib/time";

const show = (v: string | number | Date | null) => (v === null ? "—" : v instanceof Date ? formatDateTime(v) : typeof v === "number" ? v.toLocaleString("en-IN") : v);

/** Renders a report result: chart, the same numbers as a table, and an export link. */
export function ReportView({ outcome, config }: { outcome: RunOutcome; config: ReportConfig }) {
  if (!outcome.ok) {
    return (
      <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
        {outcome.error}
      </p>
    );
  }
  const { result, dataset, zone, periodLabel } = outcome;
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
        <ButtonLink href={`/reports/export?c=${encodeConfig(config)}`} variant="secondary" prefetch={false}>
          Export CSV
        </ButtonLink>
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
              <BarChart items={result.rows} valueLabel={result.measureLabel} />
              {result.rows.length > 20 ? <p className="mt-1 text-xs text-slate-500">The chart shows the top 20; the table has every row.</p> : null}
            </div>
          ) : null}
          <Table head={[result.groupLabel, result.measureLabel]} empty="Nothing matches.">
            {result.rows.map((r) => (
              <tr key={r.key}>
                <Td>
                  {config.groupBy ? (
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
            rows={result.rowKeys}
            cols={result.colKeys}
            cells={result.cells}
            cellHref={
              config.groupBy && config.groupBy2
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
            <ColumnChart buckets={result.buckets} valueLabel={`Records by ${result.dateLabel.toLowerCase()} date`} />
          </div>
          <Table head={["Period", "Records"]} empty="Nothing matches.">
            {result.buckets.map((b) => (
              <tr key={b.key}>
                <Td>{b.label}</Td>
                <Td className="tabular-nums">{b.value}</Td>
              </tr>
            ))}
          </Table>
        </>
      ) : (
        <Table head={result.headers} empty="Nothing matches.">
          {result.rows.map((r, i) => (
            <tr key={i}>
              {r.cells.map((c, j) => (
                <Td key={j}>
                  {j === 0 ? (
                    <Link href={r.href} className="text-indigo-700 hover:underline">
                      {show(c)}
                    </Link>
                  ) : (
                    show(c)
                  )}
                </Td>
              ))}
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
