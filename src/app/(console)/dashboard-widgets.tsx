import Link from "next/link";
import { DateTime } from "luxon";
import type { Prisma } from "@/generated/prisma/client";
import { ReminderList } from "@/components/reminders";
import { Card } from "@/components/ui";
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import type { WidgetKey } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";
import { approverIdsFor } from "@/lib/delegation";
import { listTasks } from "@/lib/my-tasks";
import { problemWhereFor } from "@/lib/problems/scope";
import { onlineTechnicians } from "@/lib/presence";
import { myReminders } from "@/lib/reminders";
import { formatRef } from "@/lib/requests/ref";
import { appTimeZone, formatDateTime } from "@/lib/time";

type Settings = { incidentPrefix: string; servicePrefix: string };
/** What every widget needs: the viewer, their request scope and the shared filters. */
export type WidgetCtx = { user: CurrentUser; settings: Settings; scope: Prisma.RequestWhereInput; open: Prisma.RequestWhereInput; overdue: Prisma.RequestWhereInput; now: Date };

export function dashboardCtx(user: CurrentUser, scope: Prisma.RequestWhereInput, settings: Settings): WidgetCtx {
  const now = new Date();
  return {
    user,
    settings,
    scope,
    now,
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
  }
}

function Frame({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="flex h-full flex-col overflow-hidden rounded-[10px]">
      <div className="flex min-h-12 items-center justify-between gap-2 border-b border-sd-border px-4">
        <h2 className="text-[15px] font-semibold text-sd-title">{title}</h2>
        {action}
      </div>
      <div className="flex-1 p-4">{children}</div>
    </Card>
  );
}

function Tile({ label, value, href, tone }: { label: string; value: number; href: string; tone?: "alert" }) {
  return (
    <Link href={href} className="block rounded-lg border border-slate-200 bg-white p-4 hover:border-indigo-300">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-3xl font-semibold tabular-nums ${tone === "alert" && value > 0 ? "text-red-700" : "text-slate-900"}`}>{value}</div>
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
    approverIdsFor(db, user.id).then((ids) => db.approval.count({ where: { approverId: { in: ids }, status: "PENDING", stage: { isActive: true } } })),
    db.request.count({ where: { AND: [open, { technicianId: user.id, awaitingSince: { not: null } }] } }),
  ]);
  return (
    <div className="grid gap-3 sm:grid-cols-4 lg:grid-cols-7">
      <Tile label="My open" value={mine} href="/requests?view=mine" />
      <Tile label="My overdue" value={myOverdue} href={`/requests?view=overdue&technician=${user.id}`} tone="alert" />
      <Tile label="My due today" value={today} href={`/requests?view=due_today&technician=${user.id}`} />
      <Tile label="Unassigned" value={unassigned} href="/requests?view=unassigned" />
      <Tile label="On hold" value={onHold} href="/requests?view=on_hold" />
      <Tile label="My approvals" value={approvals} href="/approvals" />
      <Tile label="Awaiting my update" value={awaiting} href={`/requests?view=awaiting&technician=${user.id}`} tone="alert" />
    </div>
  );
}

async function ByTechnician({ ctx }: { ctx: WidgetCtx }) {
  const [byTech, overdueByTech, technicians] = await Promise.all([
    db.request.groupBy({ by: ["technicianId"], where: ctx.open, _count: { _all: true } }),
    db.request.groupBy({ by: ["technicianId"], where: { AND: [ctx.open, ctx.overdue] }, _count: { _all: true } }),
    db.user.findMany({ where: { userType: "TECHNICIAN" }, select: { id: true, name: true } }),
  ]);
  const rows = byTech
    .map((r) => ({
      name: r.technicianId ? (technicians.find((t) => t.id === r.technicianId)?.name ?? "Unknown") : "Unassigned",
      id: r.technicianId,
      open: r._count._all,
      overdue: overdueByTech.find((o) => o.technicianId === r.technicianId)?._count._all ?? 0,
    }))
    .sort((a, b) => b.open - a.open);
  return (
    <Frame title="Open requests by technician">
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="py-1">Technician</th>
            <th className="py-1 text-right">Open</th>
            <th className="py-1 text-right">Overdue</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.id ?? "none"}>
              <td className="py-1.5">
                <Link href={`/requests?technician=${r.id ?? "none"}`} className="hover:underline">
                  {r.name}
                </Link>
              </td>
              <td className="py-1.5 text-right tabular-nums">{r.open}</td>
              <td className={`py-1.5 text-right tabular-nums ${r.overdue ? "font-medium text-red-700" : "text-slate-500"}`}>{r.overdue}</td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={3} className="py-4 text-center text-slate-500">
                No open requests.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </Frame>
  );
}

/** A donut with a legend; each slice links to the matching list. Colours follow the dataviz palette. */
function Donut({ rows, label, href }: { rows: { key: string; label: string; value: number }[]; label: string; href?: (key: string) => string }) {
  const total = rows.reduce((a, r) => a + r.value, 0);
  if (!total) return <p className="text-[13px] text-sd-muted">Nothing open.</p>;
  const colours = ["#4588f0", "#00c655", "#f59e0b", "#8b5cf6", "#ef4444", "#06b6d4", "#64748b", "#ec4899"];
  const r = 44;
  const c = 2 * Math.PI * r;
  // Each slice starts where the previous one ended.
  const slices = rows.reduce<{ key: string; frac: number; start: number }[]>((acc, row) => {
    const start = acc.length ? acc[acc.length - 1].start + acc[acc.length - 1].frac : 0;
    return [...acc, { key: row.key, frac: row.value / total, start }];
  }, []);
  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg viewBox="0 0 120 120" className="h-36 w-36 shrink-0" role="img" aria-label={label}>
        {slices.map((s, i) => (
          <circle key={s.key} cx="60" cy="60" r={r} fill="none" stroke={colours[i % colours.length]} strokeWidth="18" strokeDasharray={`${s.frac * c} ${c - s.frac * c}`} strokeDashoffset={-s.start * c} transform="rotate(-90 60 60)" />
        ))}
        <text x="60" y="64" textAnchor="middle" className="fill-slate-800 text-[18px] font-semibold">
          {total}
        </text>
      </svg>
      <ul className="space-y-1 text-[13px]">
        {rows.map((row, i) => (
          <li key={row.key} className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: colours[i % colours.length] }} aria-hidden />
            {href ? (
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
          <span className="h-3 rounded-r bg-slate-100">
            <span className="block h-3 rounded-r bg-indigo-500" style={{ width: `${(r.value / max) * 100}%` }} />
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
  const from = today.minus({ days: 6 });
  const rows = await db.request.findMany({ where: { AND: [ctx.scope, { createdAt: { gte: from.toJSDate() } }] }, select: { createdAt: true }, take: 20_000 });
  const days = Array.from({ length: 7 }, (_, i) => from.plus({ days: i }));
  const bars = days.map((d) => ({
    key: d.toISODate()!,
    label: d.toFormat("ccc d LLL"),
    value: rows.filter((r) => DateTime.fromJSDate(r.createdAt, { zone }).hasSame(d, "day")).length,
  }));
  return (
    <Frame title="Requests received in the last 7 days">
      <Bars label="Requests received per day" rows={bars} />
    </Frame>
  );
}

async function SlaByTechnician({ ctx }: { ctx: WidgetCtx }) {
  const since = new Date(ctx.now.getTime() - 30 * 86_400_000);
  const where = { AND: [ctx.scope, { createdAt: { gte: since } }] };
  const [resolution, response, technicians] = await Promise.all([
    db.request.groupBy({ by: ["technicianId"], where: { AND: [where, { isOverdue: true }] }, _count: { _all: true } }),
    db.request.groupBy({ by: ["technicianId"], where: { AND: [where, { isResponseOverdue: true }] }, _count: { _all: true } }),
    db.user.findMany({ where: { userType: "TECHNICIAN" }, select: { id: true, name: true } }),
  ]);
  const ids = [...new Set([...resolution, ...response].map((r) => r.technicianId))];
  const rows = ids
    .map((id) => ({
      id,
      name: id ? (technicians.find((t) => t.id === id)?.name ?? "Unknown") : "Unassigned",
      resolution: resolution.find((r) => r.technicianId === id)?._count._all ?? 0,
      response: response.find((r) => r.technicianId === id)?._count._all ?? 0,
    }))
    .sort((a, b) => b.resolution + b.response - (a.resolution + a.response));
  return (
    <Frame title="SLA violations by technician (30 days)">
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">No SLA violations in the last 30 days.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="py-1">Technician</th>
              <th className="py-1 text-right">Resolution missed</th>
              <th className="py-1 text-right">Response missed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id ?? "none"}>
                <td className="py-1.5">{r.name}</td>
                <td className="py-1.5 text-right tabular-nums">{r.resolution}</td>
                <td className="py-1.5 text-right tabular-nums">{r.response}</td>
              </tr>
            ))}
          </tbody>
        </table>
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
  const DONE = ["RESOLVED", "CLOSED", "CANCELLED"] as const;
  const [openProblems, unassignedProblems, cab, upcoming] = await Promise.all([
    prb ? db.problem.count({ where: { AND: [prb, { status: { notIn: [...DONE] } }] } }) : null,
    prb ? db.problem.count({ where: { AND: [prb, { status: { notIn: [...DONE] }, technicianId: null }] } }) : null,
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
            <Link href={i.href} className="block rounded-md border border-slate-200 p-2 hover:border-indigo-300">
              <span className="block text-xs text-slate-500">{i.label}</span>
              <span className="block text-2xl font-semibold tabular-nums">{i.value}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Frame>
  );
}
