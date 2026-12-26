import Link from "next/link";
import { DateTime } from "luxon";
import { AlarmClock, CalendarClock, CalendarDays, CalendarRange, CircleCheck, CirclePause, Clock, Inbox, MessageSquareReply, Ticket } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { ReminderList } from "@/components/reminders";
import { cx, menuItem } from "@/components/ui";
import type { HeatMode } from "@/lib/dashboards/analytics";
import { countByDay } from "@/lib/dashboards/days";
import { CREATED_LAST_24_HOURS, inflowWindows } from "@/lib/dashboards/inflow";
import { countedParts } from "@/lib/dashboards/parts";
import { dashboardRange, type DashboardRange } from "@/lib/dashboards/range";
import type { ChartKind } from "@/lib/dashboards/look";
import { DIMENSIONS, PICKS, picksIn, type Dimension, type PickKey, type Picks } from "@/lib/dashboards/picks";
import { ActivityNumbers, ActivityRequests, ActivityTasks } from "./dashboard-activities";
import { AllClear, Chart, Columns, Frame, type FrameTarget, SeriesChart, Share, Tile } from "./dashboard-charts";
import { Ageing, Forecast, Heatmap, Workload } from "./dashboard-analytics";
import { Insights } from "./dashboard-insights";
import { KeyNumbers, spanOf } from "./dashboard-kpis";
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { approachingSla, requestTrend, TREND_PERIODS, trendDays, type TrendPeriod } from "@/lib/dashboard-data";
import type { ActivityWidgetKey, HelpdeskWidgetKey } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import { pendingApprovalCount } from "@/lib/my-approvals";
import { listTasks } from "@/lib/my-tasks";
import { problemViewWhere } from "@/lib/problems/list";
import { problemWhereFor } from "@/lib/problems/scope";
import { onlineTechnicians } from "@/lib/presence";
import { myReminders } from "@/lib/reminders";
import { formatRef } from "@/lib/requests/ref";
import { completedInWhere } from "@/lib/requests/sla-bands";
import { dayText } from "@/lib/history-values";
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
  /** Phase 374: the dashboard the widget sits on (its menu links there): Helpdesk, or a custom one. */
  dashboard: FrameTarget;
  /** Phase 378: the chart a custom dashboard chose for a widget that counts by category. */
  chart?: ChartKind;
  /** Phase 384: what the heatmap shows. */
  heat: HeatMode;
  /** Phase 385: the period the key numbers cover and what they are compared with. */
  range: DashboardRange;
  /** Phase 437: what the charts with a choice count by, and every choice in the address, for the links that keep them. */
  picks: Picks;
  chosen: Record<string, string>;
};

export function dashboardCtx(
  user: CurrentUser,
  scope: Prisma.RequestWhereInput,
  settings: Settings,
  opts: { trend?: TrendPeriod; heat?: HeatMode; range?: DashboardRange; filters?: Record<string, string>; frame?: FrameTarget; chart?: ChartKind; picks?: Picks; chosen?: Record<string, string> } = {},
): WidgetCtx {
  const now = new Date();
  return {
    user,
    settings,
    scope,
    now,
    trend: opts.trend ?? "last-week",
    filters: opts.filters ?? {},
    dashboard: opts.frame ?? "helpdesk",
    chart: opts.chart,
    heat: opts.heat ?? "missed",
    range: opts.range ?? dashboardRange({}, now, appTimeZone()),
    picks: opts.picks ?? picksIn({}),
    chosen: opts.chosen ?? {},
    open: { AND: [scope, { status: { statusType: "IN_PROGRESS" as const } }] },
    overdue: { OR: [{ isOverdue: true }, { slaPausedAt: null, resolutionDueAt: { lt: now } }] },
  };
}

/**
 * Phase 371: the request list showing what a number counts, with the dashboard's site and group.
 * "All" time is pinned, so the person's own Time Filter on the list cannot narrow it.
 */
export function listHref(ctx: Pick<WidgetCtx, "filters">, params: Record<string, string> = {}) {
  return `/requests?${new URLSearchParams({ ...params, ...ctx.filters, range: "all" }).toString()}`;
}

/** Phase 371: an advanced-filter condition for the list (fields the list has no own filter for). */
export const advOf = (field: string, value: string) => JSON.stringify({ match: "all", conditions: [value === "none" ? { field, operator: "isEmpty" } : { field, operator: "is", value }] });

/** Renders one widget; each one loads only its own data. */
export function Widget({ k, ctx }: { k: HelpdeskWidgetKey | ActivityWidgetKey; ctx: WidgetCtx }) {
  switch (k) {
    case "kpis":
      return <KeyNumbers ctx={ctx} />;
    case "insights":
      return <Insights ctx={ctx} />;
    case "forecast":
      return <Forecast ctx={ctx} />;
    case "sla-heatmap":
      return <Heatmap ctx={ctx} />;
    case "ageing":
      return <Ageing ctx={ctx} />;
    case "workload":
      return <Workload ctx={ctx} />;
    case "tiles":
      return <Tiles ctx={ctx} />;
    case "by-technician":
      return <CountsBy ctx={ctx} />;
    case "by-priority":
      return <ByPriority ctx={ctx} />;
    case "due-soon":
      return <DueSoon ctx={ctx} />;
    case "overdue":
      return <Overdue ctx={ctx} />;
    case "reminders":
      return <Reminders ctx={ctx} />;
    case "by-mode":
      return <OpenBy ctx={ctx} />;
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
      return <SlaBy ctx={ctx} />;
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
    case "inflow":
      return <Inflow ctx={ctx} />;
    case "by-category":
      return <ByCategory ctx={ctx} />;
    case "act-numbers":
      return <ActivityNumbers ctx={ctx} />;
    case "act-requests":
      return <ActivityRequests ctx={ctx} />;
    case "act-tasks":
      return <ActivityTasks ctx={ctx} />;
    case "act-inflow":
      return <Inflow ctx={ctx} />;
  }
}

/**
 * Phase 406: requests received in the last 24 hours, 7 days and 30 days, side by side, each number
 * opening its requests. Counted within the viewer's scope and the dashboard's filters, like every
 * widget; the page's Period does not move it (the three windows are its own). The 24 hours roll
 * with the clock, so a list opened a while after the page was drawn can differ by a request.
 */
async function Inflow({ ctx }: { ctx: WidgetCtx }) {
  const windows = inflowWindows(ctx.now, appTimeZone());
  const counts = await Promise.all(windows.map((w) => db.request.count({ where: { AND: [ctx.scope, { createdAt: w.createdAt }] } })));
  // Fixed hues, as the counters: the colour only tells the three apart, the words say which is which.
  const look = {
    "24h": { Icon: Clock, from: "oklch(52% 0.2 262)" },
    "7d": { Icon: CalendarDays, from: "oklch(48% 0.24 285)" },
    "30d": { Icon: CalendarRange, from: "oklch(48% 0.13 160)" },
  } as const;
  return (
    <div role="group" aria-label="Request inflow" className="grid grid-cols-1 gap-3 @lg:grid-cols-3">
      {windows.map((w, i) => (
        <Tile key={w.key} label={w.label} value={counts[i]} href={listHref(ctx, { view: "all", created: w.period ? spanOf(w.period) : CREATED_LAST_24_HOURS })} {...look[w.key]} />
      ))}
    </div>
  );
}

/**
 * Phase 406: open requests per category, the largest first, each part opening its requests.
 * Categories that were made inactive keep their name here while requests still carry them.
 */
async function ByCategory({ ctx }: { ctx: WidgetCtx }) {
  const counts = await db.request.groupBy({ by: ["categoryId"], where: ctx.open, _count: { _all: true } });
  const ids = counts.flatMap((c) => (c.categoryId ? [c.categoryId] : []));
  const categories = ids.length ? await db.category.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const rows = countedParts(
    counts.map((c) => ({ id: c.categoryId, count: c._count._all })),
    new Map(categories.map((c) => [c.id, c.name])),
    "Not set",
  );
  return (
    <Frame dashboard={ctx.dashboard} title="Open requests by category">
      <Chart as={ctx.chart} fallback="donut" rows={rows} label="Open requests by category" href={(k) => listHref(ctx, { adv: advOf("categoryId", k) })} />
    </Frame>
  );
}

/** The person's own open requests, counted with the same filters as the lists they open. */
export async function myCounts(ctx: WidgetCtx) {
  const { user, open, overdue } = ctx;
  const start = DateTime.fromJSDate(ctx.now, { zone: appTimeZone() }).startOf("day");
  const [mine, myOverdue, today, awaiting] = await Promise.all([
    db.request.count({ where: { AND: [open, { technicianId: user.id }] } }),
    db.request.count({ where: { AND: [open, { technicianId: user.id }, overdue] } }),
    db.request.count({ where: { AND: [open, { technicianId: user.id }, { resolutionDueAt: { gte: start.toJSDate(), lt: start.plus({ days: 1 }).toJSDate() } }] } }),
    db.request.count({ where: { AND: [open, { technicianId: user.id, awaitingSince: { not: null } }] } }),
  ]);
  return { mine, myOverdue, today, awaiting };
}

/** The lists those counts open. */
export const myLists = (ctx: WidgetCtx) => ({
  mine: listHref(ctx, { view: "mine" }),
  myOverdue: listHref(ctx, { view: "overdue", technician: ctx.user.id }),
  today: listHref(ctx, { view: "due_today", technician: ctx.user.id }),
  awaiting: listHref(ctx, { view: "awaiting", technician: ctx.user.id }),
});

async function Tiles({ ctx }: { ctx: WidgetCtx }) {
  const { user, open } = ctx;
  const [{ mine, myOverdue, today, awaiting }, unassigned, onHold, approvals] = await Promise.all([
    myCounts(ctx),
    db.request.count({ where: { AND: [open, { technicianId: null }] } }),
    db.request.count({ where: { AND: [open, { status: { stopTimer: true } }] } }),
    pendingApprovalCount(user.id),
  ]);
  const lists = myLists(ctx);
  return (
    // Fixed hues (not the accent): white text keeps 4.5:1 or better on every stop. My approvals
    // opens the approvals page, which has no site or group: it counts every pending approval.
    <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4 @3xl:grid-cols-7">
      <Tile label="My open" value={mine} href={lists.mine} from="oklch(52% 0.2 262)" Icon={Ticket} />
      <Tile label="My overdue" value={myOverdue} href={lists.myOverdue} from="oklch(52% 0.21 25)" Icon={AlarmClock} />
      <Tile label="My due today" value={today} href={lists.today} from="oklch(54% 0.16 50)" Icon={CalendarClock} />
      <Tile label="Unassigned" value={unassigned} href={listHref(ctx, { view: "unassigned" })} from="oklch(48% 0.24 285)" Icon={Inbox} />
      <Tile label="On hold" value={onHold} href={listHref(ctx, { view: "on_hold" })} from="oklch(45% 0.05 264)" Icon={CirclePause} />
      <Tile label="My approvals" value={approvals} href="/approvals" from="oklch(48% 0.13 160)" Icon={CircleCheck} />
      <Tile label="Awaiting my update" value={awaiting} href={lists.awaiting} from="oklch(50% 0.2 350)" Icon={MessageSquareReply} />
    </div>
  );
}

type CountRow = { id: string | null; count: number };
const FIELD = { technician: "technicianId", priority: "priorityId", mode: "modeId", level: "levelId", category: "categoryId", group: "groupId" } as const satisfies Record<Dimension, string>;

/** Requests counted by one property, the ones without it under null. */
async function countBy(by: Dimension, where: Prisma.RequestWhereInput): Promise<CountRow[]> {
  const field = FIELD[by];
  // The property is one of six fixed names; the rows are typed as any one of them.
  const rows = await db.request.groupBy({ by: [field as "technicianId"], where, _count: { _all: true } });
  return rows.map((r) => ({ id: (r as Record<string, unknown>)[field] as string | null, count: r._count._all }));
}

/** The names of a property's values, those made inactive too: requests still carry them. */
async function namesOf(by: Dimension): Promise<{ id: string; name: string }[]> {
  const select = { id: true, name: true } as const;
  const orderBy = [{ sortOrder: "asc" as const }, { name: "asc" as const }];
  switch (by) {
    case "technician":
      return db.user.findMany({ where: { userType: "TECHNICIAN" }, select });
    case "priority":
      return db.priority.findMany({ select, orderBy });
    case "mode":
      return db.mode.findMany({ select, orderBy });
    case "level":
      return db.level.findMany({ select, orderBy });
    case "category":
      return db.category.findMany({ select, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
    case "group":
      return db.technicianGroup.findMany({ select, orderBy: { name: "asc" } });
  }
}

/** What the requests without the property are called. */
const WITHOUT: Record<Dimension, string> = { technician: "Unassigned", priority: "Not set", mode: "Not recorded", level: "Not set", category: "Not set", group: "No group" };

/** The request list's own filter for a value of the property ("none": without one). */
const filterFor = (by: Dimension, id: string): Record<string, string> =>
  by === "technician" || by === "priority" || by === "group" ? { [by]: id } : { adv: advOf(FIELD[by], id) };

/** Phase 437: the choices of what a chart counts by, for its menu. */
function pickMenu(ctx: WidgetCtx, key: PickKey, title: (by: Dimension) => string) {
  return PICKS[key].map((d) => (
    <Link
      key={d}
      href={dashboardHref(ctx, { [key]: d === PICKS[key][0] ? "" : d })}
      scroll={false}
      aria-current={d === ctx.picks[key] ? "true" : undefined}
      className={cx(menuItem, d === ctx.picks[key] && "font-medium text-indigo-700")}
    >
      {title(d)}
    </Link>
  ));
}

/** Open requests by technician (Phase 437: or priority, mode, level or category), with those on hold and overdue. */
async function CountsBy({ ctx }: { ctx: WidgetCtx }) {
  const by = ctx.picks.counts;
  const [open, onHold, overdue, names] = await Promise.all([
    countBy(by, ctx.open),
    // On hold: open requests in a status that stops the timer, as the counters count them.
    countBy(by, { AND: [ctx.open, { status: { stopTimer: true } }] }),
    countBy(by, { AND: [ctx.open, ctx.overdue] }),
    namesOf(by),
  ]);
  const countFor = (list: CountRow[], id: string | null) => list.find((o) => o.id === id)?.count ?? 0;
  const rows = open
    .map((r) => ({
      name: r.id ? (names.find((t) => t.id === r.id)?.name ?? "Unknown") : WITHOUT[by],
      id: r.id,
      open: r.count,
      onHold: countFor(onHold, r.id),
      overdue: countFor(overdue, r.id),
    }))
    .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
  const list = (id: string | null, view?: string) => listHref(ctx, { ...(view ? { view } : {}), ...filterFor(by, id ?? "none") });
  const th = "sticky top-0 h-8 bg-white px-2 text-xs font-medium text-sd-muted";
  const heading = (d: Dimension) => `Open requests by ${DIMENSIONS[d]}`;
  return (
    <Frame dashboard={ctx.dashboard} title={heading(by)} menu={pickMenu(ctx, "counts", heading)}>
      <table className="w-full text-[0.8125rem]">
        <thead className="text-[0.8rem] text-sd-muted">
          <tr>
            <th className={cx(th, "text-left")}>{by.charAt(0).toUpperCase() + by.slice(1)}</th>
            <th className={cx(th, "w-20 text-center")}>Open</th>
            <th className={cx(th, "w-20 text-center")}>On hold</th>
            <th className={cx(th, "w-20 text-center")}>Overdue</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-sd-border">
          {rows.map((r) => (
            <tr key={r.id ?? "none"}>
              <td className="px-2 py-1.5">
                <Link href={list(r.id)} className="text-sd-text hover:text-indigo-700 hover:underline">
                  {r.name}
                </Link>
              </td>
              {/* Phase 371: each number opens the requests it counts. */}
              <td className="px-2 py-1.5 text-center tabular-nums">
                <Link href={list(r.id)} aria-label={`${r.name}, open: ${r.open}`} className="hover:text-indigo-700 hover:underline">
                  {r.open}
                </Link>
              </td>
              <td className="px-2 py-1.5 text-center tabular-nums">
                <Link href={list(r.id, "on_hold")} aria-label={`${r.name}, on hold: ${r.onHold}`} className="hover:text-indigo-700 hover:underline">
                  {r.onHold}
                </Link>
              </td>
              <td className={cx("px-2 py-1.5 text-center tabular-nums", r.overdue ? "text-red-600" : "text-sd-muted")}>
                <Link href={list(r.id, "overdue")} aria-label={`${r.name}, overdue: ${r.overdue}`} className="hover:underline">
                  {r.overdue}
                </Link>
              </td>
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
    <Frame dashboard={ctx.dashboard} title="Open requests by priority">
      <Chart as={ctx.chart} fallback="bars" label="Open requests by priority" rows={rows} href={(k) => listHref(ctx, { priority: k })} />
    </Frame>
  );
}

/** Open requests by mode (Phase 437: or category or level). */
async function OpenBy({ ctx }: { ctx: WidgetCtx }) {
  const by = ctx.picks.open;
  const [counts, names] = await Promise.all([countBy(by, ctx.open), namesOf(by)]);
  const valueOf = (id: string | null) => counts.find((c) => c.id === id)?.count ?? 0;
  const rows = [...names.map((m) => ({ key: m.id, label: m.name, value: valueOf(m.id) })), { key: "none", label: WITHOUT[by], value: valueOf(null) }].filter((r) => r.value);
  const heading = (d: Dimension) => `Open requests by ${DIMENSIONS[d]}`;
  return (
    <Frame dashboard={ctx.dashboard} title={heading(by)} menu={pickMenu(ctx, "open", heading)}>
      <Chart as={ctx.chart} fallback="donut" rows={rows} label={heading(by)} href={(k) => listHref(ctx, filterFor(by, k))} />
    </Frame>
  );
}

async function Received({ ctx }: { ctx: WidgetCtx }) {
  const zone = appTimeZone();
  const today = DateTime.fromJSDate(ctx.now, { zone }).startOf("day");
  const from = today.minus({ days: 19 });
  const rows = await db.request.findMany({ where: { AND: [ctx.scope, { createdAt: { gte: from.toJSDate() } }] }, select: { createdAt: true }, take: 20_000 });
  const days = Array.from({ length: 20 }, (_, i) => from.plus({ days: i }));
  const values = countByDay(
    rows.map((r) => r.createdAt),
    days,
  );
  return (
    <Frame dashboard={ctx.dashboard} title={`Requests received in the last 20 days (${rows.length})`}>
      {/* Phase 388: columns unless a custom dashboard chose a line, an area or a table. */}
      {rows.length ? (
        <SeriesChart as={ctx.chart} fallback="columns" label="Requests received per day" days={days} series={[{ key: "received", label: "Received", values }]} href={(_, day) => listHref(ctx, { view: "all", created: day })} />
      ) : (
        <p className="text-[0.8125rem] text-sd-muted">No requests in the last 20 days.</p>
      )}
    </Frame>
  );
}

/** Requests of the last 30 days that missed a target, by technician (Phase 437: or priority, category, level or group). */
async function SlaBy({ ctx }: { ctx: WidgetCtx }) {
  const by = ctx.picks.sla;
  const since = new Date(ctx.now.getTime() - 30 * 86_400_000);
  const where = { AND: [ctx.scope, { createdAt: { gte: since } }] };
  const [resolution, response, either, names] = await Promise.all([
    countBy(by, { AND: [where, { isOverdue: true }] }),
    countBy(by, { AND: [where, { isResponseOverdue: true }] }),
    // A request that missed both targets counts once in its column.
    countBy(by, { AND: [where, { OR: [{ isOverdue: true }, { isResponseOverdue: true }] }] }),
    namesOf(by),
  ]);
  const countFor = (list: CountRow[], id: string | null) => list.find((r) => r.id === id)?.count ?? 0;
  const rows = either
    .map((r) => {
      const name = r.id ? (names.find((t) => t.id === r.id)?.name ?? "Unknown") : WITHOUT[by];
      return {
        key: r.id ?? "none",
        label: name,
        value: r.count,
        title: `${name}: ${r.count} request${r.count === 1 ? "" : "s"} missed a target (resolution ${countFor(resolution, r.id)}, response ${countFor(response, r.id)})`,
      };
    })
    .sort((a, b) => b.value - a.value);
  const heading = (d: Dimension) => `SLA violations by ${DIMENSIONS[d]}`;
  return (
    <Frame dashboard={ctx.dashboard} title={`${heading(by)} (30 days)`} menu={pickMenu(ctx, "sla", heading)}>
      {rows.length === 0 ? (
        <p className="text-[0.8125rem] text-sd-muted">No SLA violations in the last 30 days.</p>
      ) : (
        <Columns label={`Requests that missed their resolution or response target in the last 30 days, per ${DIMENSIONS[by]}`} rows={rows} tone="red" />
      )}
    </Frame>
  );
}

async function Completed({ ctx }: { ctx: WidgetCtx }) {
  const zone = appTimeZone();
  const today = DateTime.fromJSDate(ctx.now, { zone }).startOf("day");
  const from = today.minus({ days: 19 });
  const rows = await db.request.findMany({
    // Phase 371: dated as the list's "completed on" filter dates it (resolved, else closed), so the
    // title's total is the sum of the bars.
    where: { AND: [ctx.scope, { status: { statusType: "COMPLETED" } }, completedInWhere({ gte: from.toJSDate(), lt: today.plus({ days: 1 }).toJSDate() })] },
    select: { resolvedAt: true, closedAt: true },
    take: 20_000,
  });
  const days = Array.from({ length: 20 }, (_, i) => from.plus({ days: i }));
  const doneAt = (r: { resolvedAt: Date | null; closedAt: Date | null }) => r.resolvedAt ?? r.closedAt!;
  const values = countByDay(rows.map(doneAt), days);
  return (
    <Frame dashboard={ctx.dashboard} title={`Requests completed in the last 20 days (${rows.length})`}>
      {/* Phase 388: bars unless a custom dashboard chose columns, a line, an area or a table. */}
      {rows.length ? (
        <SeriesChart as={ctx.chart} fallback="bars" label="Requests completed per day" days={days} series={[{ key: "completed", label: "Completed", values }]} href={(_, day) => listHref(ctx, { view: "completed", completed: day })} />
      ) : (
        <p className="text-sm text-slate-500">Nothing to show.</p>
      )}
    </Frame>
  );
}

/**
 * The dashboard the widget sits on, with a choice changed; "" goes back to the standard one.
 * Phase 385: the chosen period stays (it is not in `filters`, which the request list reads).
 * Phase 437: so do the dashboard itself and the choices made in its other widgets.
 */
export const dashboardHref = (ctx: Pick<WidgetCtx, "filters" | "range" | "dashboard" | "chosen">, change: Record<string, string>) => {
  const all: Record<string, string> = { ...(ctx.dashboard === "helpdesk" ? {} : { dashboard: ctx.dashboard }), ...ctx.filters, ...ctx.range.params, ...ctx.chosen, ...change };
  const q = new URLSearchParams(Object.entries(all).filter(([, v]) => v !== "")).toString();
  return q ? `/dashboard?${q}` : "/dashboard";
};

async function Trend({ ctx }: { ctx: WidgetCtx }) {
  const days = trendDays(ctx.trend, ctx.now, appTimeZone(), await firstWeekday());
  const series = await requestTrend(ctx.scope, days, ctx.now);
  const title = TREND_PERIODS[ctx.trend];
  return (
    <Frame
      dashboard={ctx.dashboard}
      title={title}
      menu={(Object.keys(TREND_PERIODS) as TrendPeriod[]).map((p) => (
        <Link
          key={p}
          href={dashboardHref(ctx, { trend: p === "last-week" ? "" : p })}
          aria-current={p === ctx.trend ? "true" : undefined}
          className={cx(menuItem, p === ctx.trend && "font-medium text-indigo-700")}
        >
          {TREND_PERIODS[p]}
        </Link>
      ))}
    >
      {/* Phase 388: lines unless a custom dashboard chose the table. */}
      <SeriesChart
        as={ctx.chart}
        fallback="lines"
        label={`${title}: received, overdue and completed per day`}
        days={days}
        series={series}
        href={(key, day) =>
          key === "inbound"
            ? listHref(ctx, { view: "all", created: day })
            : key === "overdue"
              ? listHref(ctx, { view: "all", due: day, missed: "1" })
              : listHref(ctx, { view: "completed", completed: day })
        }
      />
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
    <Frame dashboard={ctx.dashboard} title="Requests approaching SLA violation">
      {rows.some((r) => r.value) ? (
        <Columns label="Open requests due within 60, 60 to 120 and 120 to 180 minutes" rows={rows} tone="indigo" href={(k) => listHref(ctx, { approaching: k })} />
      ) : (
        <NextDue ctx={ctx} />
      )}
    </Frame>
  );
}

/** Phase 383: nothing due in the next 3 hours: say so, and list the next requests that are due. */
async function NextDue({ ctx }: { ctx: WidgetCtx }) {
  const rows = await db.request.findMany({
    where: { AND: [ctx.open, { slaPausedAt: null, resolutionDueAt: { gt: ctx.now } }] },
    orderBy: { resolutionDueAt: "asc" },
    take: 4,
    include: listInclude,
  });
  return (
    <div className="space-y-3">
      <AllClear>No open request reaches its target in the next 3 hours.</AllClear>
      {rows.length ? (
        <div>
          <p className="mb-1 text-[0.75rem] font-semibold text-sd-muted">Next due</p>
          <RequestList rows={rows} settings={ctx.settings} empty="" />
        </div>
      ) : null}
    </div>
  );
}

async function SlaViolated({ ctx }: { ctx: WidgetCtx }) {
  const [violated, open] = await Promise.all([db.request.count({ where: { AND: [ctx.open, ctx.overdue] } }), db.request.count({ where: ctx.open })]);
  return (
    <Frame dashboard={ctx.dashboard} title="SLA violated requests">
      <Share
        part={violated}
        whole={open}
        partLabel="SLA violated"
        wholeLabel="Open"
        tone={violated ? "red" : "indigo"}
        sentence={violated ? "Open requests past their resolution target." : "No open request is past its resolution target."}
        partHref={listHref(ctx, { view: "overdue" })}
        wholeHref={listHref(ctx, { view: "open" })}
      />
    </Frame>
  );
}

async function UnassignedOpen({ ctx }: { ctx: WidgetCtx }) {
  const [unassigned, open] = await Promise.all([db.request.count({ where: { AND: [ctx.open, { technicianId: null }] } }), db.request.count({ where: ctx.open })]);
  return (
    <Frame dashboard={ctx.dashboard} title="Unassigned and open requests">
      <Share
        part={unassigned}
        whole={open}
        partLabel="Unassigned"
        wholeLabel="Open"
        tone={unassigned ? "amber" : "indigo"}
        sentence={unassigned ? "Open requests no technician has picked up." : "Every open request has a technician."}
        partHref={listHref(ctx, { view: "unassigned" })}
        wholeHref={listHref(ctx, { view: "open" })}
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
    <Frame dashboard={ctx.dashboard} title="Due in the next 4 hours">
      <RequestList rows={rows} settings={ctx.settings} empty="Nothing due soon." />
    </Frame>
  );
}

async function Overdue({ ctx }: { ctx: WidgetCtx }) {
  const rows = await db.request.findMany({ where: { AND: [ctx.open, ctx.overdue] }, orderBy: { resolutionDueAt: "asc" }, take: 8, include: listInclude });
  return (
    <Frame
      dashboard={ctx.dashboard}
      title="Overdue"
      action={
        <Link href={listHref(ctx, { view: "overdue" })} className="text-sm text-indigo-700 hover:underline">
          All
        </Link>
      }
    >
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
      dashboard={ctx.dashboard}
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
      dashboard={ctx.dashboard}
      title="Unassigned requests"
      action={
        <Link href={listHref(ctx, { view: "unassigned" })} className="text-sm text-indigo-700 hover:underline">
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
      dashboard={ctx.dashboard}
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
      dashboard={ctx.dashboard}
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
            <span className={`shrink-0 text-xs ${t.overdue ? "font-medium text-red-700" : "text-slate-500"}`}>{t.dueAt ? (t.wholeDay ? dayText(t.dueAt) : formatDateTime(t.dueAt)) : t.module}</span>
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
    <Frame dashboard={ctx.dashboard} title="Problems and changes">
      {items.length === 0 ? <p className="text-sm text-slate-500">You do not have access to problems or changes.</p> : null}
      <ul className="grid grid-cols-2 gap-3 text-sm">
        {items.map((i) => (
          <li key={i.label}>
            <Link href={i.href} className="block rounded-md bg-sd-bubble p-3 hover:bg-indigo-50">
              <span className="block text-xs text-slate-500">{i.label}</span>
              <span className="block text-2xl font-semibold tabular-nums">{i.value}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Frame>
  );
}
