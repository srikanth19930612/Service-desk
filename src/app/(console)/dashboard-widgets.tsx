import Link from "next/link";
import { DateTime } from "luxon";
import { AlarmClock, CalendarClock, ChevronDown, CircleCheck, CirclePause, Inbox, MessageSquareReply, Ticket, type LucideIcon } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { ReminderList } from "@/components/reminders";
import { Card, cx, menuItem } from "@/components/ui";
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { approachingSla, requestTrend, TREND_PERIODS, trendDays, type TrendPeriod } from "@/lib/dashboard-data";
import type { WidgetKey } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import { pendingApprovalCount } from "@/lib/my-approvals";
import { listTasks } from "@/lib/my-tasks";
import { problemViewWhere } from "@/lib/problems/list";
import { problemWhereFor } from "@/lib/problems/scope";
import { onlineTechnicians } from "@/lib/presence";
import { myReminders } from "@/lib/reminders";
import { formatRef } from "@/lib/requests/ref";
import { appTimeZone, formatDateTime } from "@/lib/time";

type Settings = { incidentPrefix: string; servicePrefix: string };
/** What every widget needs: the viewer, their request scope and the shared filters. */
export type WidgetCtx = {
  user: CurrentUser;
  settings: Settings;
  scope: Prisma.RequestWhereInput;
  open: Prisma.RequestWhereInput;
  overdue: Prisma.RequestWhereInput;
  now: Date;
  /** The period the trend widget shows, and the dashboard's own filters to keep in its links. */
  trend: TrendPeriod;
  filters: Record<string, string>;
};

export function dashboardCtx(user: CurrentUser, scope: Prisma.RequestWhereInput, settings: Settings, opts: { trend?: TrendPeriod; filters?: Record<string, string> } = {}): WidgetCtx {
  const now = new Date();
  return {
    user,
    settings,
    scope,
    now,
    trend: opts.trend ?? "last-week",
    filters: opts.filters ?? {},
    open: { AND: [scope, { status: { statusType: "IN_PROGRESS" as const } }] },
    overdue: { OR: [{ isOverdue: true }, { slaPausedAt: null, resolutionDueAt: { lt: now } }] },
  };
}

/** Renders one widget; each one loads only its own data. */
export function Widget({ k, ctx }: { k: WidgetKey; ctx: WidgetCtx }) {
  switch (k) {
    case "tiles":
      return <Tiles ctx={ctx} />;
    case "by-technician":
      return <ByTechnician ctx={ctx} />;
    case "by-priority":
      return <ByPriority ctx={ctx} />;
    case "due-soon":
      return <DueSoon ctx={ctx} />;
    case "overdue":
      return <Overdue ctx={ctx} />;
    case "reminders":
      return <Reminders ctx={ctx} />;
    case "by-mode":
      return <ByMode ctx={ctx} />;
    case "received":
      return <Received ctx={ctx} />;
    case "unassigned":
      return <Unassigned ctx={ctx} />;
    case "my-tasks":
      return <MyTasks ctx={ctx} />;
    case "itsm":
      return <Itsm ctx={ctx} />;
    case "online":
      return <Online ctx={ctx} />;
    case "sla-by-technician":
      return <SlaByTechnician ctx={ctx} />;
    case "completed":
      return <Completed ctx={ctx} />;
    case "trend":
      return <Trend ctx={ctx} />;
    case "approaching-sla":
      return <ApproachingSla ctx={ctx} />;
    case "sla-violated":
      return <SlaViolated ctx={ctx} />;
    case "unassigned-open":
      return <UnassignedOpen ctx={ctx} />;
  }
}

function Frame({ title, action, menu, children }: { title: string; action?: React.ReactNode; menu?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="flex h-full flex-col">
      <div className="flex min-h-14 items-center gap-1 px-5 pt-1">
        <h2 className="text-[1rem] font-extrabold tracking-[-0.01em] text-sd-title">{title}</h2>
        {/* The widget's menu sits after the heading, so the heading's name stays the title alone.
            Keyed by the title, so choosing a period (which changes the title) closes it. */}
        <details key={title} className="relative">
          <summary aria-label={`${title} menu`} title="Widget menu" className="flex h-6 w-6 cursor-pointer list-none items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-sd-title [&::-webkit-details-marker]:hidden">
            <ChevronDown className="h-4 w-4" aria-hidden />
          </summary>
          <div className="absolute left-0 top-full z-30 mt-1 w-48 rounded-[0.875rem] border border-sd-border bg-white p-1.5 shadow-pop">
            {menu}
            <Link href="/dashboard/customise" className={menuItem}>
              Customise
            </Link>
          </div>
        </details>
        {action ? <div className="ml-auto">{action}</div> : null}
      </div>
      <div className="max-h-72 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
    </Card>
  );
}

/** A counter: a bright gradient tile with its icon, the number and what it counts. */
function Tile({ label, value, href, from, to, Icon }: { label: string; value: number; href: string; from: string; to: string; Icon: LucideIcon }) {
  return (
    <Link
      href={href}
      className="group relative block overflow-hidden rounded-xl px-4 pb-4 pt-3.5 text-white shadow-card transition-transform hover:-translate-y-0.5"
      style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      <span aria-hidden className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-[0.75rem] bg-white/20">
        <Icon className="h-[1.125rem] w-[1.125rem]" strokeWidth={2.2} />
      </span>
      <div className="mt-6 text-[2.25rem] font-extrabold leading-none tracking-[-0.03em] tabular-nums">{value}</div>
      <div className="mt-1.5 text-[0.8125rem] font-semibold text-white/90">{label}</div>
    </Link>
  );
}

async function Tiles({ ctx }: { ctx: WidgetCtx }) {
  const { user, open, overdue } = ctx;
  const start = DateTime.fromJSDate(ctx.now, { zone: appTimeZone() }).startOf("day");
  const [mine, myOverdue, today, unassigned, onHold, approvals, awaiting] = await Promise.all([
    db.request.count({ where: { AND: [open, { technicianId: user.id }] } }),
    db.request.count({ where: { AND: [open, { technicianId: user.id }, overdue] } }),
    db.request.count({ where: { AND: [open, { technicianId: user.id }, { resolutionDueAt: { gte: start.toJSDate(), lt: start.plus({ days: 1 }).toJSDate() } }] } }),
    db.request.count({ where: { AND: [open, { technicianId: null }] } }),
    db.request.count({ where: { AND: [open, { status: { stopTimer: true } }] } }),
    pendingApprovalCount(user.id),
    db.request.count({ where: { AND: [open, { technicianId: user.id, awaitingSince: { not: null } }] } }),
  ]);
  return (
    // Fixed hues (not the accent): white text keeps 4.5:1 or better on every stop.
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
      <Tile label="My open" value={mine} href="/requests?view=mine" from="oklch(52% 0.2 262)" to="oklch(62% 0.17 255)" Icon={Ticket} />
      <Tile label="My overdue" value={myOverdue} href={`/requests?view=overdue&technician=${user.id}`} from="oklch(52% 0.21 25)" to="oklch(60% 0.19 32)" Icon={AlarmClock} />
      <Tile label="My due today" value={today} href={`/requests?view=due_today&technician=${user.id}`} from="oklch(54% 0.16 50)" to="oklch(60% 0.15 60)" Icon={CalendarClock} />
      <Tile label="Unassigned" value={unassigned} href="/requests?view=unassigned" from="oklch(48% 0.24 285)" to="oklch(57% 0.22 295)" Icon={Inbox} />
      <Tile label="On hold" value={onHold} href="/requests?view=on_hold" from="oklch(45% 0.05 292)" to="oklch(53% 0.05 292)" Icon={CirclePause} />
      <Tile label="My approvals" value={approvals} href="/approvals" from="oklch(48% 0.13 160)" to="oklch(55% 0.13 165)" Icon={CircleCheck} />
      <Tile label="Awaiting my update" value={awaiting} href={`/requests?view=awaiting&technician=${user.id}`} from="oklch(50% 0.2 350)" to="oklch(57% 0.19 0)" Icon={MessageSquareReply} />
    </div>
  );
}

async function ByTechnician({ ctx }: { ctx: WidgetCtx }) {
  const [byTech, onHoldByTech, overdueByTech, technicians] = await Promise.all([
    db.request.groupBy({ by: ["technicianId"], where: ctx.open, _count: { _all: true } }),
    // On hold: open requests in a status that stops the timer, as the counters count them.
    db.request.groupBy({ by: ["technicianId"], where: { AND: [ctx.open, { status: { stopTimer: true } }] }, _count: { _all: true } }),
    db.request.groupBy({ by: ["technicianId"], where: { AND: [ctx.open, ctx.overdue] }, _count: { _all: true } }),
    db.user.findMany({ where: { userType: "TECHNICIAN" }, select: { id: true, name: true } }),
  ]);
  const countFor = (list: { technicianId: string | null; _count: { _all: number } }[], id: string | null) => list.find((o) => o.technicianId === id)?._count._all ?? 0;
  const rows = byTech
    .map((r) => ({
      name: r.technicianId ? (technicians.find((t) => t.id === r.technicianId)?.name ?? "Unknown") : "Unassigned",
      id: r.technicianId,
      open: r._count._all,
      onHold: countFor(onHoldByTech, r.technicianId),
      overdue: countFor(overdueByTech, r.technicianId),
    }))
    .sort((a, b) => b.open - a.open);
  const th = "sticky top-0 h-8 bg-white px-2 text-xs font-medium text-sd-muted";
  return (
    <Frame title="Open requests by technician">
      <table className="w-full text-[0.8125rem]">
        <thead className="text-[0.8rem] text-sd-muted">
          <tr>
            <th className={cx(th, "text-left")}>Technician</th>
            <th className={cx(th, "w-20 text-center")}>Open</th>
            <th className={cx(th, "w-20 text-center")}>On hold</th>
            <th className={cx(th, "w-20 text-center")}>Overdue</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-sd-border">
          {rows.map((r) => (
            <tr key={r.id ?? "none"}>
              <td className="px-2 py-1.5">
                <Link href={`/requests?technician=${r.id ?? "none"}`} className="text-sd-text hover:text-indigo-700 hover:underline">
                  {r.name}
                </Link>
              </td>
              <td className="px-2 py-1.5 text-center tabular-nums">{r.open}</td>
              <td className="px-2 py-1.5 text-center tabular-nums">{r.onHold}</td>
              <td className={cx("px-2 py-1.5 text-center tabular-nums", r.overdue ? "text-red-600" : "text-sd-muted")}>{r.overdue}</td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={4} className="py-4 text-center text-sd-muted">
                No open requests.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </Frame>
  );
}

/**
 * The categorical colours for the donut, in a fixed order: the dataviz reference palette,
 * checked with its validator, with its own steps on the dark surface.
 */
const VIZ_LIGHT = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
const VIZ_DARK = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];
const vizVars = (hexes: string[]) => hexes.map((h, i) => `--viz-${i + 1}:${h}`).join(";");
/** The card's own colour, for the ring that keeps overlapping marks apart. */
const RING_LIGHT = "--viz-ring:#fff";
const RING_DARK = "--viz-ring:oklch(21% 0.02 292)";
const VIZ_CSS = `.viz-cat{${vizVars(VIZ_LIGHT)};${RING_LIGHT}}:root[data-theme=dark] .viz-cat{${vizVars(VIZ_DARK)};${RING_DARK}}@media (prefers-color-scheme:dark){:root[data-theme=system] .viz-cat{${vizVars(VIZ_DARK)};${RING_DARK}}}`;

/** A donut with its legend underneath; each legend entry can link to the matching list. */
function Donut({ rows: all, label, href }: { rows: { key: string; label: string; value: number }[]; label: string; href?: (key: string) => string }) {
  const total = all.reduce((a, r) => a + r.value, 0);
  if (!total) return <p className="text-[0.8125rem] text-sd-muted">Nothing open.</p>;
  // Eight colours at most: anything past the seventh slice is folded into "Other".
  const rows = all.length > 8 ? [...all.slice(0, 7), { key: "other", label: "Other", value: all.slice(7).reduce((a, r) => a + r.value, 0) }] : all;
  const r = 44;
  const c = 2 * Math.PI * r;
  // Each slice starts where the previous one ended.
  const slices = rows.reduce<{ key: string; label: string; value: number; frac: number; start: number }[]>((acc, row) => {
    const start = acc.length ? acc[acc.length - 1].start + acc[acc.length - 1].frac : 0;
    return [...acc, { ...row, frac: row.value / total, start }];
  }, []);
  return (
    <div className="viz-cat flex flex-col items-center gap-3">
      <style>{VIZ_CSS}</style>
      <svg viewBox="0 0 120 120" className="h-36 w-36 shrink-0" role="img" aria-label={label}>
        {slices.map((s, i) => (
          <circle key={s.key} cx="60" cy="60" r={r} fill="none" stroke={`var(--viz-${i + 1})`} strokeWidth="18" strokeDasharray={`${s.frac * c} ${c - s.frac * c}`} strokeDashoffset={-s.start * c} transform="rotate(-90 60 60)">
            <title>{`${s.label}: ${s.value}`}</title>
          </circle>
        ))}
        <text x="60" y="64" textAnchor="middle" className="fill-sd-title text-[1.2rem] font-semibold">
          {total}
        </text>
      </svg>
      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[0.8rem] text-sd-text">
        {rows.map((row, i) => (
          <li key={row.key} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: `var(--viz-${i + 1})` }} aria-hidden />
            {href && row.key !== "other" ? (
              <Link href={href(row.key)} className="hover:underline">
                {row.label}
              </Link>
            ) : (
              row.label
            )}
            <span className="tabular-nums text-sd-muted">{row.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Vertical columns with the value over each one, as the reference's charts show them. One
 * series, so one colour: the widget's title names it.
 */
function Columns({ label, rows, tone }: { label: string; rows: { key: string; label: string; value: number; title: string }[]; tone: "indigo" | "red" }) {
  const W = 520;
  const H = 210;
  const left = 30;
  const top = 20;
  const bottom = 28;
  const plotW = W - left - 8;
  const plotH = H - top - bottom;
  const base = top + plotH;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const ticks = [...new Set([0, Math.round(max / 2), max])];
  const step = plotW / Math.max(1, rows.length);
  const bw = Math.min(24, Math.max(6, step * 0.45));
  // Labels are thinned so they never overlap, and long names are shortened.
  const every = Math.ceil(rows.length / 8);
  const clip = (t: string) => (t.length > 14 ? `${t.slice(0, 13)}…` : t);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
      {ticks.map((t) => {
        const y = base - (t / max) * plotH;
        return (
          <g key={t}>
            <line x1={left} x2={W - 8} y1={y} y2={y} className="stroke-sd-border" strokeWidth={1} />
            <text x={left - 6} y={y + 4} textAnchor="end" className="fill-sd-muted text-[0.6667rem] tabular-nums">
              {t}
            </text>
          </g>
        );
      })}
      {rows.map((r, i) => {
        const h = (r.value / max) * plotH;
        const mid = left + i * step + step / 2;
        const x = mid - bw / 2;
        return (
          <g key={r.key}>
            <title>{r.title}</title>
            {/* A wider invisible target, so short columns are easy to hover. */}
            <rect x={left + i * step} y={top} width={step} height={plotH} fill="transparent" />
            {h >= 4 ? (
              // Rounded at the top only, anchored at the baseline.
              <path d={`M${x},${base} v${-(h - 4)} a4,4 0 0 1 4,-4 h${bw - 8} a4,4 0 0 1 4,4 v${h - 4} z`} className={tone === "red" ? "fill-red-500" : "fill-indigo-500"} />
            ) : h > 0 ? (
              <rect x={x} y={base - h} width={bw} height={h} className={tone === "red" ? "fill-red-500" : "fill-indigo-500"} />
            ) : null}
            <text x={mid} y={base - h - 5} textAnchor="middle" className="fill-sd-text text-[0.7333rem] tabular-nums">
              {r.value}
            </text>
            {i % every === 0 ? (
              <text x={mid} y={H - 9} textAnchor="middle" className="fill-sd-muted text-[0.7333rem]">
                {clip(r.label)}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

function Bars({ label, rows, href }: { label: string; rows: { key: string; label: string; value: number }[]; href?: (key: string) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.some((r) => r.value)) return <p className="text-sm text-slate-500">Nothing to show.</p>;
  return (
    <ul className="space-y-2" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-3 text-sm" title={`${r.label}: ${r.value}`}>
          {href ? (
            <Link href={href(r.key)} className="truncate text-slate-700 hover:underline">
              {r.label}
            </Link>
          ) : (
            <span className="truncate text-slate-700">{r.label}</span>
          )}
          <span className="h-2 overflow-hidden rounded-full bg-slate-100">
            <span className="block h-2 rounded-full bg-indigo-500" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="text-right tabular-nums text-slate-700">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

async function ByPriority({ ctx }: { ctx: WidgetCtx }) {
  const [counts, priorities] = await Promise.all([
    db.request.groupBy({ by: ["priorityId"], where: ctx.open, _count: { _all: true } }),
    db.priority.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  const rows = [
    ...priorities.map((p) => ({ key: p.id, label: p.name, value: counts.find((c) => c.priorityId === p.id)?._count._all ?? 0 })),
    { key: "none", label: "Not set", value: counts.find((c) => c.priorityId === null)?._count._all ?? 0 },
  ];
  return (
    <Frame title="Open requests by priority">
      <Bars label="Open requests by priority" rows={rows} href={(k) => (k === "none" ? "/requests" : `/requests?priority=${k}`)} />
    </Frame>
  );
}

async function ByMode({ ctx }: { ctx: WidgetCtx }) {
  const [counts, modes] = await Promise.all([db.request.groupBy({ by: ["modeId"], where: ctx.open, _count: { _all: true } }), db.mode.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] })]);
  const rows = [
    ...modes.map((m) => ({ key: m.id, label: m.name, value: counts.find((c) => c.modeId === m.id)?._count._all ?? 0 })),
    { key: "none", label: "Not recorded", value: counts.find((c) => c.modeId === null)?._count._all ?? 0 },
  ].filter((r) => r.value);
  return (
    <Frame title="Open requests by mode">
      <Donut rows={rows} label="Open requests by mode" />
    </Frame>
  );
}

async function Received({ ctx }: { ctx: WidgetCtx }) {
  const zone = appTimeZone();
  const today = DateTime.fromJSDate(ctx.now, { zone }).startOf("day");
  const from = today.minus({ days: 19 });
  const rows = await db.request.findMany({ where: { AND: [ctx.scope, { createdAt: { gte: from.toJSDate() } }] }, select: { createdAt: true }, take: 20_000 });
  const days = Array.from({ length: 20 }, (_, i) => from.plus({ days: i }));
  const bars = days.map((d) => {
    const value = rows.filter((r) => DateTime.fromJSDate(r.createdAt, { zone }).hasSame(d, "day")).length;
    return { key: d.toISODate()!, label: d.toFormat("d LLL"), value, title: `${d.toFormat("cccc d LLL")}: ${value} received` };
  });
  return (
    <Frame title={`Requests received in the last 20 days (${rows.length})`}>
      {rows.length ? <Columns label="Requests received per day" rows={bars} tone="indigo" /> : <p className="text-[0.8125rem] text-sd-muted">No requests in the last 20 days.</p>}
    </Frame>
  );
}

async function SlaByTechnician({ ctx }: { ctx: WidgetCtx }) {
  const since = new Date(ctx.now.getTime() - 30 * 86_400_000);
  const where = { AND: [ctx.scope, { createdAt: { gte: since } }] };
  const [resolution, response, either, technicians] = await Promise.all([
    db.request.groupBy({ by: ["technicianId"], where: { AND: [where, { isOverdue: true }] }, _count: { _all: true } }),
    db.request.groupBy({ by: ["technicianId"], where: { AND: [where, { isResponseOverdue: true }] }, _count: { _all: true } }),
    // A request that missed both targets counts once in its column.
    db.request.groupBy({ by: ["technicianId"], where: { AND: [where, { OR: [{ isOverdue: true }, { isResponseOverdue: true }] }] }, _count: { _all: true } }),
    db.user.findMany({ where: { userType: "TECHNICIAN" }, select: { id: true, name: true } }),
  ]);
  const countFor = (list: { technicianId: string | null; _count: { _all: number } }[], id: string | null) => list.find((r) => r.technicianId === id)?._count._all ?? 0;
  const rows = either
    .map((r) => {
      const name = r.technicianId ? (technicians.find((t) => t.id === r.technicianId)?.name ?? "Unknown") : "Unassigned";
      const value = r._count._all;
      return {
        key: r.technicianId ?? "none",
        label: name,
        value,
        title: `${name}: ${value} request${value === 1 ? "" : "s"} missed a target (resolution ${countFor(resolution, r.technicianId)}, response ${countFor(response, r.technicianId)})`,
      };
    })
    .sort((a, b) => b.value - a.value);
  return (
    <Frame title="SLA violations by technician (30 days)">
      {rows.length === 0 ? (
        <p className="text-[0.8125rem] text-sd-muted">No SLA violations in the last 30 days.</p>
      ) : (
        <Columns label="Requests that missed their resolution or response target in the last 30 days, per technician" rows={rows} tone="red" />
      )}
    </Frame>
  );
}

async function Completed({ ctx }: { ctx: WidgetCtx }) {
  const zone = appTimeZone();
  const today = DateTime.fromJSDate(ctx.now, { zone }).startOf("day");
  const from = today.minus({ days: 19 });
  const rows = await db.request.findMany({
    where: { AND: [ctx.scope, { status: { statusType: "COMPLETED" } }, { OR: [{ resolvedAt: { gte: from.toJSDate() } }, { closedAt: { gte: from.toJSDate() } }] }] },
    select: { resolvedAt: true, closedAt: true },
    take: 20_000,
  });
  const days = Array.from({ length: 20 }, (_, i) => from.plus({ days: i }));
  const doneAt = (r: { resolvedAt: Date | null; closedAt: Date | null }) => r.resolvedAt ?? r.closedAt!;
  const bars = days.map((d) => ({
    key: d.toISODate()!,
    label: d.toFormat("d LLL"),
    value: rows.filter((r) => DateTime.fromJSDate(doneAt(r), { zone }).hasSame(d, "day")).length,
  }));
  return (
    <Frame title={`Requests completed in the last 20 days (${rows.length})`}>
      <Bars label="Requests completed per day" rows={bars} />
    </Frame>
  );
}

/**
 * Lines over days, one per series, with a dot on every day and the day's values on hover. The
 * colours follow the categorical order; the legend names each series with its total.
 */
function Lines({ label, days, series }: { label: string; days: DateTime[]; series: { key: string; label: string; values: number[] }[] }) {
  const W = 520;
  const H = 210;
  const left = 30;
  const top = 14;
  const bottom = 28;
  const plotW = W - left - 14;
  const plotH = H - top - bottom;
  const base = top + plotH;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const ticks = [...new Set([0, Math.round(max / 2), max])];
  const step = days.length > 1 ? plotW / (days.length - 1) : 0;
  const x = (i: number) => left + (days.length > 1 ? i * step : plotW / 2);
  const y = (v: number) => base - (v / max) * plotH;
  const every = Math.ceil(days.length / 8);
  const dayLabel = (d: DateTime) => (days.length <= 7 ? d.toFormat("ccc") : d.toFormat("d LLL"));
  const slot = days.length > 1 ? step : plotW;
  return (
    <div className="viz-cat">
      <style>{VIZ_CSS}</style>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={W - 8} y1={y(t)} y2={y(t)} className="stroke-sd-border" strokeWidth={1} />
            <text x={left - 6} y={y(t) + 4} textAnchor="end" className="fill-sd-muted text-[0.6667rem] tabular-nums">
              {t}
            </text>
          </g>
        ))}
        {series.map((s, si) => (
          <g key={s.key}>
            <polyline points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={`var(--viz-${si + 1})`} strokeWidth={2} strokeLinejoin="round" />
            {s.values.map((v, i) => (
              // A ring in the card colour keeps overlapping dots apart.
              <circle key={i} cx={x(i)} cy={y(v)} r={4} fill={`var(--viz-${si + 1})`} stroke="var(--viz-ring)" strokeWidth={2} />
            ))}
          </g>
        ))}
        {days.map((d, i) => (
          <g key={d.toISODate()}>
            {/* A full-height target per day: hovering anywhere over the day shows all its values. */}
            <rect x={x(i) - slot / 2} y={top} width={slot} height={plotH} fill="transparent">
              <title>{`${d.toFormat("cccc d LLL")}: ${series.map((s) => `${s.label} ${s.values[i]}`).join(", ")}`}</title>
            </rect>
            {i % every === 0 ? (
              <text x={x(i)} y={H - 9} textAnchor="middle" className="fill-sd-muted text-[0.7333rem]">
                {dayLabel(d)}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
      <ul className="mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[0.8rem] text-sd-text">
        {series.map((s, si) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded" style={{ backgroundColor: `var(--viz-${si + 1})` }} aria-hidden />
            {s.label}
            <span className="tabular-nums text-sd-muted">({s.values.reduce((a, v) => a + v, 0)})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const dashboardHref = (ctx: WidgetCtx, extra: Record<string, string>) => {
  const q = new URLSearchParams({ ...ctx.filters, ...extra }).toString();
  return q ? `/?${q}` : "/";
};

async function Trend({ ctx }: { ctx: WidgetCtx }) {
  const days = trendDays(ctx.trend, ctx.now, appTimeZone(), await firstWeekday());
  const series = await requestTrend(ctx.scope, days, ctx.now);
  const title = TREND_PERIODS[ctx.trend];
  return (
    <Frame
      title={title}
      menu={(Object.keys(TREND_PERIODS) as TrendPeriod[]).map((p) => (
        <Link
          key={p}
          href={dashboardHref(ctx, p === "last-week" ? {} : { trend: p })}
          aria-current={p === ctx.trend ? "true" : undefined}
          className={cx(menuItem, p === ctx.trend && "font-medium text-indigo-700")}
        >
          {TREND_PERIODS[p]}
        </Link>
      ))}
    >
      <Lines label={`${title}: received, overdue and completed per day`} days={days} series={series} />
    </Frame>
  );
}

async function ApproachingSla({ ctx }: { ctx: WidgetCtx }) {
  const bands = await approachingSla(ctx.open, ctx.now);
  const rows = bands.map((b) => ({
    key: String(b.minutes),
    label: `${b.minutes} min`,
    value: b.value,
    title: `${b.value} open request${b.value === 1 ? "" : "s"} due in ${b.from}–${b.minutes} minutes`,
  }));
  return (
    <Frame title="Requests approaching SLA violation">
      <Columns label="Open requests due within 60, 60 to 120 and 120 to 180 minutes" rows={rows} tone="indigo" />
    </Frame>
  );
}

async function SlaViolated({ ctx }: { ctx: WidgetCtx }) {
  const [violated, open] = await Promise.all([db.request.count({ where: { AND: [ctx.open, ctx.overdue] } }), db.request.count({ where: ctx.open })]);
  return (
    <Frame title="SLA violated requests">
      <Bars
        label="Open requests past their resolution target, and all open requests"
        rows={[
          { key: "overdue", label: "SLA violated", value: violated },
          { key: "open", label: "Open", value: open },
        ]}
        href={(k) => `/requests?view=${k}`}
      />
    </Frame>
  );
}

async function UnassignedOpen({ ctx }: { ctx: WidgetCtx }) {
  const [unassigned, open] = await Promise.all([db.request.count({ where: { AND: [ctx.open, { technicianId: null }] } }), db.request.count({ where: ctx.open })]);
  return (
    <Frame title="Unassigned and open requests">
      <Bars
        label="Open requests with no technician, and all open requests"
        rows={[
          { key: "unassigned", label: "Unassigned", value: unassigned },
          { key: "open", label: "Open", value: open },
        ]}
        href={(k) => `/requests?view=${k}`}
      />
    </Frame>
  );
}

function RequestList({ rows, settings, empty }: { rows: { number: number; kind: "INCIDENT" | "SERVICE_REQUEST"; subject: string; resolutionDueAt: Date | null; technician: { name: string } | null }[]; settings: Settings; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100 text-sm">
      {rows.map((r) => (
        <li key={r.number} className="flex justify-between gap-3 py-1.5">
          <Link href={`/requests/${r.number}`} className="min-w-0 truncate text-indigo-700 hover:underline">
            <span className="text-slate-500">{formatRef(r, settings)}</span> {r.subject}
          </Link>
          <span className="shrink-0 text-xs text-slate-500">
            {r.technician?.name ?? "Unassigned"} · {formatDateTime(r.resolutionDueAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}

const listInclude = { technician: { select: { name: true } } } as const;

async function DueSoon({ ctx }: { ctx: WidgetCtx }) {
  const rows = await db.request.findMany({
    where: { AND: [ctx.open, { slaPausedAt: null, isOverdue: false, resolutionDueAt: { gte: ctx.now, lt: new Date(ctx.now.getTime() + 4 * 3600_000) } }] },
    orderBy: { resolutionDueAt: "asc" },
    take: 8,
    include: listInclude,
  });
  return (
    <Frame title="Due in the next 4 hours">
      <RequestList rows={rows} settings={ctx.settings} empty="Nothing due soon." />
    </Frame>
  );
}

async function Overdue({ ctx }: { ctx: WidgetCtx }) {
  const rows = await db.request.findMany({ where: { AND: [ctx.open, ctx.overdue] }, orderBy: { resolutionDueAt: "asc" }, take: 8, include: listInclude });
  return (
    <Frame title="Overdue">
      <RequestList rows={rows} settings={ctx.settings} empty="Nothing overdue." />
    </Frame>
  );
}

async function Online({ ctx }: { ctx: WidgetCtx }) {
  const [online, away] = await Promise.all([
    onlineTechnicians(ctx.now),
    db.technicianUnavailability.count({ where: { startsAt: { lte: ctx.now }, endsAt: { gt: ctx.now }, user: { isActive: true } } }),
  ]);
  return (
    <Frame
      title={`Online technicians (${online.length})`}
      action={
        <Link href="/team" className="text-sm text-indigo-700 hover:underline">
          Team
        </Link>
      }
    >
      {online.length === 0 ? <p className="text-sm text-slate-500">Nobody is online.</p> : null}
      <ul className="space-y-1 text-sm">
        {online.slice(0, 10).map((t) => (
          <li key={t.id}>
            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-green-500" aria-hidden />
            {t.name}
            {t.groups.length ? <span className="ml-1 text-xs text-slate-500">{t.groups.join(", ")}</span> : null}
          </li>
        ))}
      </ul>
      {away ? <p className="mt-2 text-xs text-slate-500">{away} on leave now.</p> : null}
    </Frame>
  );
}

async function Unassigned({ ctx }: { ctx: WidgetCtx }) {
  const rows = await db.request.findMany({ where: { AND: [ctx.open, { technicianId: null }] }, orderBy: { createdAt: "asc" }, take: 8, include: listInclude });
  return (
    <Frame
      title="Unassigned requests"
      action={
        <Link href="/requests?view=unassigned" className="text-sm text-indigo-700 hover:underline">
          All
        </Link>
      }
    >
      <RequestList rows={rows} settings={ctx.settings} empty="Everything is assigned." />
    </Frame>
  );
}

async function Reminders({ ctx }: { ctx: WidgetCtx }) {
  const rows = await myReminders(ctx.user.id, { take: 5 });
  return (
    <Frame
      title="My reminders"
      action={
        <Link href="/reminders" className="text-sm text-indigo-700 hover:underline">
          All reminders and add one
        </Link>
      }
    >
      <ReminderList rows={rows} settings={ctx.settings} />
      <div className="mt-3 border-t border-slate-100 pt-3 text-sm">
        <Link href="/activities" className="text-indigo-700 hover:underline">
          My open tasks and activities
        </Link>
        {" · "}
        <Link href="/scheduler" className="text-indigo-700 hover:underline">
          Scheduler
        </Link>
        {" · "}
        <Link href="/timesheets" className="text-indigo-700 hover:underline">
          My timesheet
        </Link>
      </div>
    </Frame>
  );
}

async function MyTasks({ ctx }: { ctx: WidgetCtx }) {
  const { rows } = await listTasks(ctx.user, { who: "mine", open: true }, 8);
  return (
    <Frame
      title="My open tasks"
      action={
        <Link href="/activities" className="text-sm text-indigo-700 hover:underline">
          All
        </Link>
      }
    >
      {rows.length === 0 ? <p className="text-sm text-slate-500">No open tasks.</p> : null}
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((t) => (
          <li key={`${t.module}-${t.id}`} className="flex justify-between gap-3 py-1.5">
            <Link href={t.href} className="min-w-0 truncate text-indigo-700 hover:underline">
              {t.title}
            </Link>
            <span className={`shrink-0 text-xs ${t.overdue ? "font-medium text-red-700" : "text-slate-500"}`}>{t.dueAt ? formatDateTime(t.dueAt) : t.module}</span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

async function Itsm({ ctx }: { ctx: WidgetCtx }) {
  const prb = problemWhereFor(ctx.user, "view");
  const chg = changeWhereFor(ctx.user, "view");
  const weekEnd = new Date(ctx.now.getTime() + 7 * 86_400_000);
  // The same filters as the views the counts link to.
  const [openProblems, unassignedProblems, cab, upcoming] = await Promise.all([
    prb ? db.problem.count({ where: { AND: [prb, problemViewWhere("open", { userId: ctx.user.id })] } }) : null,
    prb ? db.problem.count({ where: { AND: [prb, problemViewWhere("unassigned", { userId: ctx.user.id })] } }) : null,
    chg ? db.change.count({ where: { AND: [chg, { cabStatus: "PENDING", completedAt: null }] } }) : null,
    chg ? db.change.count({ where: { AND: [chg, { completedAt: null, scheduledStart: { gte: ctx.now, lt: weekEnd } }] } }) : null,
  ]);
  const items = [
    openProblems !== null ? { label: "Open problems", value: openProblems, href: "/problems?view=open" } : null,
    unassignedProblems !== null ? { label: "Unassigned problems", value: unassignedProblems, href: "/problems?view=unassigned" } : null,
    cab !== null ? { label: "Changes waiting for CAB", value: cab, href: "/changes?view=cab" } : null,
    upcoming !== null ? { label: "Changes starting this week", value: upcoming, href: "/changes?view=upcoming" } : null,
  ].filter((x): x is { label: string; value: number; href: string } => x !== null);
  return (
    <Frame title="Problems and changes">
      {items.length === 0 ? <p className="text-sm text-slate-500">You do not have access to problems or changes.</p> : null}
      <ul className="grid grid-cols-2 gap-3 text-sm">
        {items.map((i) => (
          <li key={i.label}>
            <Link href={i.href} className="block rounded-[0.875rem] bg-sd-bubble p-3 hover:bg-indigo-50">
              <span className="block text-xs text-slate-500">{i.label}</span>
              <span className="block text-2xl font-semibold tabular-nums">{i.value}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Frame>
  );
}
