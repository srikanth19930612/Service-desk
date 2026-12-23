// Report builder: a plain GET form, so every choice is a shareable URL and nothing runs
// until "Show report". Only options the chosen dataset defines are offered.
import { Card } from "@/components/ui";
import type { ReportConfig } from "@/lib/reports/config";
import type { Dataset } from "@/lib/reports/datasets";

const label = "block text-xs font-medium text-slate-600";
const input = "mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm";

export async function Builder({ datasets, dataset, config }: { datasets: Dataset[]; dataset: Dataset | null; config: ReportConfig | null }) {
  const c = config;
  const filterOptions = dataset ? await Promise.all(dataset.filters.map(async (f) => ({ f, opts: typeof f.options === "function" ? await f.options() : f.options }))) : [];
  return (
    <Card className="p-4">
      <form action="/reports/new" className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="b-dataset" className={label}>
              Data
            </label>
            <select id="b-dataset" name="dataset" defaultValue={dataset?.key ?? ""} className={input}>
              <option value="">— Choose —</option>
              {datasets.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>
          {dataset ? (
            <>
              <div>
                <label htmlFor="b-type" className={label}>
                  Report type
                </label>
                <select id="b-type" name="type" defaultValue={c?.type ?? "summary"} className={input}>
                  <option value="summary">Summary (one grouping)</option>
                  <option value="matrix">Matrix (two groupings)</option>
                  <option value="timeseries">Over time</option>
                  <option value="tabular">List of records</option>
                </select>
              </div>
              <div>
                <label htmlFor="b-dateField" className={label}>
                  Date
                </label>
                <select id="b-dateField" name="dateField" defaultValue={c?.dateField ?? dataset.dates[0].key} className={input}>
                  {dataset.dates.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="b-period" className={label}>
                  Period
                </label>
                <select id="b-period" name="period" defaultValue={c?.period ?? "30d"} className={input}>
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
                  <option value="90d">Last 90 days</option>
                  <option value="365d">Last 12 months</option>
                  <option value="thisMonth">This month</option>
                  <option value="lastMonth">Last month</option>
                  <option value="all">Any time</option>
                </select>
              </div>
            </>
          ) : null}
        </div>
        {dataset ? (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <label htmlFor="b-groupBy" className={label}>
                  Group by (summary, matrix rows)
                </label>
                <select id="b-groupBy" name="groupBy" defaultValue={c?.groupBy ?? dataset.groups[0]?.key} className={input}>
                  {dataset.groups.map((g) => (
                    <option key={g.key} value={g.key}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="b-groupBy2" className={label}>
                  Then by (matrix columns)
                </label>
                <select id="b-groupBy2" name="groupBy2" defaultValue={c?.groupBy2 ?? ""} className={input}>
                  <option value="">—</option>
                  {dataset.groups.map((g) => (
                    <option key={g.key} value={g.key}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="b-measure" className={label}>
                  Measure (summary)
                </label>
                <select id="b-measure" name="measure" defaultValue={c?.measure ?? "count"} className={input}>
                  <option value="count">Number of records</option>
                  {dataset.measures.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="b-interval" className={label}>
                  Time step (over time)
                </label>
                <select id="b-interval" name="interval" defaultValue={c?.interval ?? "month"} className={input}>
                  <option value="day">Day</option>
                  <option value="week">Week</option>
                  <option value="month">Month</option>
                </select>
              </div>
            </div>
            <div className="max-w-xs">
              <label htmlFor="b-listGroupBy" className={label}>
                Group the list by (list of records)
              </label>
              <select id="b-listGroupBy" name="listGroupBy" defaultValue={c?.listGroupBy ?? ""} className={input}>
                <option value="">— None —</option>
                {dataset.groups.map((g) => (
                  <option key={g.key} value={g.key}>
                    {g.label}
                  </option>
                ))}
              </select>
            </div>
            <fieldset>
              <legend className={label}>Columns (list of records)</legend>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {dataset.columns.map((col) => (
                  <label key={col.key} className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" name="col" value={col.key} defaultChecked={(c?.columns.length ? c.columns : dataset.defaultColumns).includes(col.key)} />
                    {col.label}
                  </label>
                ))}
              </div>
            </fieldset>
            {filterOptions.length ? (
              <div className="grid gap-3 sm:grid-cols-3">
                {filterOptions.map(({ f, opts }) => (
                  <div key={f.key}>
                    <label htmlFor={`b-f-${f.key}`} className={label}>
                      Only {f.label.toLowerCase()} (any if none chosen)
                    </label>
                    <select id={`b-f-${f.key}`} name={`f_${f.key}`} multiple defaultValue={c?.filters[f.key] ?? []} className={`${input} h-24`}>
                      {opts.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
        <button className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">{dataset ? "Show report" : "Next"}</button>
      </form>
    </Card>
  );
}
