// Server-rendered SVG charts for reports. One series = one colour (#4f46e5, checked with the
// dataviz palette validator); labels use text colours; every chart sits next to a table.
const BAR = "#4f46e5";

type Item = { label: string; value: number; display: string };

/** Horizontal bars for categories, largest first. Shows at most `limit` bars. */
export function BarChart({ items, valueLabel, limit = 20 }: { items: Item[]; valueLabel: string; limit?: number }) {
  const shown = items.filter((i) => Number.isFinite(i.value)).slice(0, limit);
  if (!shown.length) return null;
  const max = Math.max(...shown.map((i) => i.value), 0) || 1;
  const rowH = 26;
  const labelW = 190;
  const barW = 460;
  const W = labelW + barW + 90;
  const H = shown.length * rowH + 8;
  const clip = (s: string) => (s.length > 28 ? `${s.slice(0, 27)}…` : s);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full max-w-3xl" role="img" aria-label={`Bar chart: ${valueLabel}`}>
      {shown.map((it, i) => {
        const y = i * rowH + 4;
        const w = Math.max((it.value / max) * barW, it.value > 0 ? 2 : 0);
        return (
          <g key={i}>
            <title>{`${it.label}: ${it.display}`}</title>
            <text x={labelW - 8} y={y + rowH / 2 + 4} textAnchor="end" className="fill-slate-700 text-[0.8rem]">
              {clip(it.label)}
            </text>
            {/* Rounded at the data end only, anchored at the baseline. */}
            <path d={`M${labelW},${y + 4} h${Math.max(w - 4, 0)} a4,4 0 0 1 4,4 v${rowH - 16} a4,4 0 0 1 -4,4 h${-Math.max(w - 4, 0)} z`} fill={BAR} />
            <text x={labelW + w + 6} y={y + rowH / 2 + 4} className="fill-slate-600 text-[0.8rem] tabular-nums">
              {it.display}
            </text>
          </g>
        );
      })}
      <line x1={labelW} y1={0} x2={labelW} y2={H} className="stroke-slate-300" strokeWidth={1} />
    </svg>
  );
}

/** Columns over time. Labels are thinned so they never overlap. */
export function ColumnChart({ buckets, valueLabel }: { buckets: { label: string; value: number }[]; valueLabel: string }) {
  if (!buckets.length) return null;
  const W = 760;
  const H = 240;
  const left = 40;
  const bottom = 34;
  const top = 10;
  const plotW = W - left - 10;
  const plotH = H - bottom - top;
  const max = Math.max(...buckets.map((b) => b.value), 1);
  const step = plotW / buckets.length;
  const bw = Math.max(Math.min(step - 2, 28), 1);
  const every = Math.ceil(buckets.length / 12);
  const ticks = [0, Math.round(max / 2), max];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full max-w-4xl" role="img" aria-label={`Column chart: ${valueLabel}`}>
      {ticks.map((t) => {
        const y = top + plotH - (t / max) * plotH;
        return (
          <g key={t}>
            <line x1={left} x2={W - 10} y1={y} y2={y} className="stroke-slate-200" strokeWidth={1} />
            <text x={left - 6} y={y + 4} textAnchor="end" className="fill-slate-500 text-[0.7333rem] tabular-nums">
              {t}
            </text>
          </g>
        );
      })}
      {buckets.map((b, i) => {
        const h = (b.value / max) * plotH;
        const x = left + i * step + (step - bw) / 2;
        return (
          <g key={i}>
            <title>{`${b.label}: ${b.value}`}</title>
            {/* Invisible wider target so small columns are easy to hover. */}
            <rect x={left + i * step} y={top} width={step} height={plotH} fill="transparent" />
            {h > 0 ? <path d={`M${x},${top + plotH} v${-Math.max(h - 4, 0)} a4,4 0 0 1 4,-4 h${Math.max(bw - 8, 0)} a4,4 0 0 1 4,4 v${Math.max(h - 4, 0)} z`} fill={BAR} /> : null}
            {i % every === 0 ? (
              <text x={left + i * step + step / 2} y={H - bottom + 16} textAnchor="middle" className="fill-slate-500 text-[0.7333rem]">
                {b.label}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

/** Matrix as a table, with cells shaded on one hue by size. */
export function MatrixTable({
  rowLabel,
  rows,
  cols,
  cells,
  cellHref,
  cellSize,
}: {
  rowLabel: string;
  rows: { key: string; label: string }[];
  cols: { key: string; label: string }[];
  cells: Record<string, number>;
  /** Link for a non-empty cell (drill-down to its records). */
  cellHref?: (rowKey: string, colKey: string) => string;
  /** Each value cell's least width and height in pixels (Report settings). */
  cellSize?: { width: number; height: number };
}) {
  const size = cellSize ? { minWidth: cellSize.width, height: cellSize.height } : undefined;
  const max = Math.max(...Object.values(cells), 1);
  const total = (r: string) => cols.reduce((s, c) => s + (cells[`${r}|${c.key}`] ?? 0), 0);
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="min-w-full text-sm">
        <thead className="border-b border-sd-border text-left text-xs font-medium text-sd-muted">
          <tr>
            <th className="px-3 py-2">{rowLabel}</th>
            {cols.map((c) => (
              <th key={c.key} className="px-3 py-2 text-right" style={size ? { minWidth: size.minWidth } : undefined}>
                {c.label}
              </th>
            ))}
            <th className="px-3 py-2 text-right">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="px-3 py-2">{r.label}</td>
              {cols.map((c) => {
                const v = cells[`${r.key}|${c.key}`] ?? 0;
                return (
                  <td key={c.key} className="px-3 py-2 text-right tabular-nums" style={{ ...size, ...(v ? { backgroundColor: `rgba(79, 70, 229, ${0.08 + (v / max) * 0.32})` } : {}) }}>
                    {v && cellHref ? (
                      <a href={cellHref(r.key, c.key)} className="text-indigo-800 hover:underline" aria-label={`${v}: ${r.label}, ${c.label}`}>
                        {v}
                      </a>
                    ) : (
                      v || ""
                    )}
                  </td>
                );
              })}
              <td className="px-3 py-2 text-right font-medium tabular-nums">{total(r.key)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A whole split into its parts (the reference draws these as pies): one bar with a 2px gap
 * between parts, and a legend naming each part with its count, so colour never stands alone.
 */
export function SplitBar({ parts, label, empty = "Nothing to show yet." }: { parts: { label: string; value: number; color: string }[]; label: string; empty?: string }) {
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((s, p) => s + p.value, 0);
  if (!total) return <p className="text-sm text-slate-500">{empty}</p>;
  const pct = (v: number) => Math.round((v / total) * 100);
  return (
    <div className="space-y-2">
      <div role="img" aria-label={`${label}: ${shown.map((p) => `${p.label} ${p.value}`).join(", ")}`} className="flex h-4 gap-[2px]">
        {shown.map((p) => (
          <div key={p.label} title={`${p.label}: ${p.value} (${pct(p.value)}%)`} className="h-full min-w-1 rounded-[4px]" style={{ flexGrow: p.value, flexBasis: 0, background: p.color }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {shown.map((p) => (
          <li key={p.label} className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
            <span className="text-slate-700">{p.label}</span>{" "}
            <span className="font-medium tabular-nums text-slate-900">{p.value}</span>{" "}
            <span className="tabular-nums text-slate-500">({pct(p.value)}%)</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
