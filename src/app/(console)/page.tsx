import Link from "next/link";
import { DateTime } from "luxon";
import { Card, PageHeader } from "@/components/ui";
import { ReminderList } from "@/components/reminders";
import { requireUser } from "@/lib/auth/session";
import { myReminders } from "@/lib/reminders";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime, appTimeZone } from "@/lib/time";

const ZONE = appTimeZone();

function Tile({ label, value, href, tone }: { label: string; value: number; href: string; tone?: "alert" }) {
  return (
    <Link href={href} className="block rounded-lg border border-slate-200 bg-white p-4 hover:border-indigo-300">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-3xl font-semibold tabular-nums ${tone === "alert" && value > 0 ? "text-red-700" : "text-slate-900"}`}>{value}</div>
    </Link>
  );
}

export default async function HomePage() {
  const user = await requireUser();
  const scope = requestWhereFor(user, "view");
  const settings = await getSetting("requests");
  if (!scope) {
    return <PageHeader title={`Welcome, ${user.name}`} description="You do not have access to requests." />;
  }
  const now = new Date();
  const startOfDay = DateTime.fromJSDate(now, { zone: ZONE }).startOf("day");
  const endOfDay = startOfDay.plus({ days: 1 }).toJSDate();
  const open = { AND: [scope, { status: { statusType: "IN_PROGRESS" as const } }] };
  const overdue = { OR: [{ isOverdue: true }, { slaPausedAt: null, resolutionDueAt: { lt: now } }] };

  const [myOpen, myOverdue, myDueToday, unassigned, onHold, approvals, byTech, byPriority, approaching, recentOverdue, priorities, technicians] =
    await Promise.all([
      db.request.count({ where: { AND: [open, { technicianId: user.id }] } }),
      db.request.count({ where: { AND: [open, { technicianId: user.id }, overdue] } }),
      db.request.count({ where: { AND: [open, { technicianId: user.id }, { resolutionDueAt: { gte: startOfDay.toJSDate(), lt: endOfDay } }] } }),
      db.request.count({ where: { AND: [open, { technicianId: null }] } }),
      db.request.count({ where: { AND: [open, { status: { stopTimer: true } }] } }),
      db.approval.count({ where: { approverId: user.id, status: "PENDING", stage: { isActive: true } } }),
      db.request.groupBy({ by: ["technicianId"], where: open, _count: { _all: true } }),
      db.request.groupBy({ by: ["priorityId"], where: open, _count: { _all: true } }),
      db.request.findMany({
        where: { AND: [open, { slaPausedAt: null, isOverdue: false, resolutionDueAt: { gte: now, lt: new Date(now.getTime() + 4 * 3600_000) } }] },
        orderBy: { resolutionDueAt: "asc" },
        take: 8,
        include: { technician: { select: { name: true } } },
      }),
      db.request.findMany({
        where: { AND: [open, overdue] },
        orderBy: { resolutionDueAt: "asc" },
        take: 8,
        include: { technician: { select: { name: true } } },
      }),
      db.priority.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
      db.user.findMany({ where: { userType: "TECHNICIAN" }, select: { id: true, name: true } }),
    ]);

  const [overdueByTech, reminders] = await Promise.all([
    db.request.groupBy({ by: ["technicianId"], where: { AND: [open, overdue] }, _count: { _all: true } }),
    myReminders(user.id, { take: 5 }),
  ]);
  const techRows = byTech
    .map((r) => ({
      name: r.technicianId ? (technicians.find((t) => t.id === r.technicianId)?.name ?? "Unknown") : "Unassigned",
      id: r.technicianId,
      open: r._count._all,
      overdue: overdueByTech.find((o) => o.technicianId === r.technicianId)?._count._all ?? 0,
    }))
    .sort((a, b) => b.open - a.open);
  const priorityRows = [
    ...priorities.map((p) => ({ label: p.name, value: byPriority.find((b) => b.priorityId === p.id)?._count._all ?? 0 })),
    { label: "Not set", value: byPriority.find((b) => b.priorityId === null)?._count._all ?? 0 },
  ];
  const maxPriority = Math.max(1, ...priorityRows.map((r) => r.value));

  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome, ${user.name}`} description="Your work at a glance." />
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="My open" value={myOpen} href="/requests?view=mine" />
        <Tile label="My overdue" value={myOverdue} href={`/requests?view=overdue&technician=${user.id}`} tone="alert" />
        <Tile label="My due today" value={myDueToday} href={`/requests?view=due_today&technician=${user.id}`} />
        <Tile label="Unassigned" value={unassigned} href="/requests?view=unassigned" />
        <Tile label="On hold" value={onHold} href="/requests?view=on_hold" />
        <Tile label="My approvals" value={approvals} href="/approvals" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-3 font-semibold">Open requests by technician</h2>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-1">Technician</th>
                <th className="py-1 text-right">Open</th>
                <th className="py-1 text-right">Overdue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {techRows.map((r) => (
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
              {techRows.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-4 text-center text-slate-500">
                    No open requests.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>

        <Card className="p-4">
          <h2 className="mb-3 font-semibold">Open requests by priority</h2>
          <ul className="space-y-2" aria-label="Open requests by priority">
            {priorityRows.map((r) => (
              <li key={r.label} className="grid grid-cols-[6rem_1fr_2.5rem] items-center gap-3 text-sm" title={`${r.label}: ${r.value}`}>
                <span className="text-slate-700">{r.label}</span>
                <span className="h-3 rounded-r bg-slate-100">
                  <span className="block h-3 rounded-r bg-indigo-500" style={{ width: `${(r.value / maxPriority) * 100}%` }} />
                </span>
                <span className="text-right tabular-nums text-slate-700">{r.value}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-4">
          <h2 className="mb-3 font-semibold">Due in the next 4 hours</h2>
          <RequestList rows={approaching} settings={settings} empty="Nothing due soon." />
        </Card>

        <Card className="p-4">
          <h2 className="mb-3 font-semibold">Overdue</h2>
          <RequestList rows={recentOverdue} settings={settings} empty="Nothing overdue." />
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-semibold">My reminders</h2>
            <Link href="/reminders" className="text-sm text-indigo-700 hover:underline">
              All reminders and add one
            </Link>
          </div>
          <ReminderList rows={reminders} settings={settings} />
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
        </Card>
      </div>
    </div>
  );
}

function RequestList({
  rows,
  settings,
  empty,
}: {
  rows: { number: number; kind: "INCIDENT" | "SERVICE_REQUEST"; subject: string; resolutionDueAt: Date | null; technician: { name: string } | null }[];
  settings: { incidentPrefix: string; servicePrefix: string };
  empty: string;
}) {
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
