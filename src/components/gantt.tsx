// Server-rendered Gantt chart: one bar per task (start to due), the done share filled in,
// milestones as diamonds and a line for today. Always shown next to the task table.
type Task = { id: string; title: string; startDate: Date | null; dueDate: Date | null; percent: number };
type Milestone = { id: string; title: string; dueDate: Date | null; done: boolean };

const DAY = 86_400_000;
const BAR = "#4f46e5";

export function Gantt({ tasks, milestones, today }: { tasks: Task[]; milestones: Milestone[]; today: Date }) {
  const dated = tasks.filter((t) => t.startDate || t.dueDate);
  const points = [...dated.flatMap((t) => [t.startDate, t.dueDate]), ...milestones.map((m) => m.dueDate)].filter((d): d is Date => d instanceof Date);
  if (!points.length) return <p className="text-sm text-slate-500">Give tasks start or due dates to see them on the chart.</p>;
  const min = Math.min(...points.map((d) => d.getTime()), today.getTime()) - DAY;
  const max = Math.max(...points.map((d) => d.getTime()), today.getTime()) + 2 * DAY;
  const labelW = 200;
  const W = 900;
  const plotW = W - labelW - 10;
  const rowH = 26;
  const top = 26;
  const H = top + (dated.length + (milestones.some((m) => m.dueDate) ? 1 : 0)) * rowH + 8;
  const x = (d: number) => labelW + ((d - min) / (max - min)) * plotW;
  // Month ticks across the range.
  const ticks: Date[] = [];
  const t0 = new Date(min);
  for (let m = new Date(Date.UTC(t0.getUTCFullYear(), t0.getUTCMonth() + 1, 1)); m.getTime() < max && ticks.length < 36; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))) ticks.push(m);
  const clip = (s: string) => (s.length > 26 ? `${s.slice(0, 25)}…` : s);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[640px]" role="img" aria-label="Project timeline">
      {ticks.map((t) => (
        <g key={t.toISOString()}>
          <line x1={x(t.getTime())} x2={x(t.getTime())} y1={top - 6} y2={H} className="stroke-slate-200" strokeWidth={1} />
          <text x={x(t.getTime()) + 3} y={14} className="fill-slate-500 text-[0.75rem]">
            {t.toLocaleString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).replace("Sept", "Sep")}
          </text>
        </g>
      ))}
      {dated.map((t, i) => {
        const start = (t.startDate ?? t.dueDate)!.getTime();
        const end = Math.max((t.dueDate ?? t.startDate)!.getTime() + DAY, start + DAY);
        const y = top + i * rowH;
        const w = Math.max(x(end) - x(start), 3);
        return (
          <g key={t.id}>
            <title>{`${t.title}: ${t.percent}% done`}</title>
            <text x={labelW - 8} y={y + rowH / 2 + 4} textAnchor="end" className="fill-slate-700 text-[0.8rem]">
              {clip(t.title)}
            </text>
            <rect x={x(start)} y={y + 6} width={w} height={rowH - 12} rx={4} fill={BAR} fillOpacity={0.25} />
            <rect x={x(start)} y={y + 6} width={(w * t.percent) / 100} height={rowH - 12} rx={4} fill={BAR} />
          </g>
        );
      })}
      {milestones
        .filter((m) => m.dueDate)
        .map((m) => {
          const cx = x(m.dueDate!.getTime());
          const cy = top + dated.length * rowH + rowH / 2;
          return (
            <g key={m.id}>
              <title>{`Milestone: ${m.title}${m.done ? " (done)" : ""}`}</title>
              <path d={`M${cx},${cy - 7} L${cx + 7},${cy} L${cx},${cy + 7} L${cx - 7},${cy} Z`} className={m.done ? "fill-emerald-600" : "fill-amber-500"} />
            </g>
          );
        })}
      {milestones.some((m) => m.dueDate) ? (
        <text x={labelW - 8} y={top + dated.length * rowH + rowH / 2 + 4} textAnchor="end" className="fill-slate-500 text-[0.8rem]">
          Milestones
        </text>
      ) : null}
      <line x1={x(today.getTime())} x2={x(today.getTime())} y1={top - 6} y2={H} className="stroke-red-500" strokeWidth={1.5} strokeDasharray="4 3" />
      <text x={x(today.getTime()) + 3} y={top - 8} className="fill-red-600 text-[0.75rem]">
        today
      </text>
    </svg>
  );
}
