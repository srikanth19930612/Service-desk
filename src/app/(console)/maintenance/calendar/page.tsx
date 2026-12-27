import Link from "next/link";
import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { scheduleWhereFor } from "@/lib/maintenance/scope";
import { runsBetween } from "@/lib/maintenance/service";
import { appTimeZone } from "@/lib/time";
import { firstWeekday } from "@/lib/instance";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** The day names from `first` (luxon weekday) on. */
const weekFrom = (first: number) => [...WEEK.slice(first - 1), ...WEEK.slice(0, first - 1)];
const MAX_PER_DAY = 6;

type Run = { id: string; name: string; kind: "REQUEST" | "CHANGE" | "TASK"; at: DateTime };

export default async function MaintenanceCalendar({ searchParams }: PageProps<"/maintenance/calendar">) {
  const user = await requireUser();
  const scope = scheduleWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const zone = appTimeZone();
  const sp = await searchParams;
  const asked = typeof sp.month === "string" && /^\d{4}-\d{2}$/.test(sp.month) ? DateTime.fromFormat(sp.month, "yyyy-MM", { zone }) : null;
  const month = (asked?.isValid ? asked : DateTime.now().setZone(zone)).startOf("month");
  // The grid runs whole weeks, starting on the instance's first day of the week.
  const first = await firstWeekday();
  const gridStart = month.minus({ days: (month.weekday - first + 7) % 7 });
  const last = month.endOf("month").startOf("day");
  const gridEnd = last.plus({ days: 7 - ((last.weekday - first + 7) % 7) });

  const schedules = await db.maintenanceSchedule.findMany({ where: { AND: [scope, { isActive: true }] }, orderBy: { name: "asc" } });
  const runs: Run[] = schedules.flatMap((s) =>
    runsBetween(s, gridStart.toJSDate(), gridEnd.toJSDate()).map((d) => ({ id: s.id, name: s.name, kind: s.kind, at: DateTime.fromJSDate(d, { zone }) })),
  );
  runs.sort((a, b) => a.at.toMillis() - b.at.toMillis());
  const byDay = new Map<string, Run[]>();
  for (const r of runs) {
    const key = r.at.toISODate()!;
    byDay.set(key, [...(byDay.get(key) ?? []), r]);
  }
  const days: DateTime[] = [];
  for (let d = gridStart; d < gridEnd; d = d.plus({ days: 1 })) days.push(d);
  const today = DateTime.now().setZone(zone).toISODate();
  const inMonth = runs.filter((r) => r.at.hasSame(month, "month"));

  const nav = (m: DateTime, label: string) => (
    <Link href={`/maintenance/calendar?month=${m.toFormat("yyyy-MM")}`} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
      {label}
    </Link>
  );
  const runLink = (r: Run) => (
    <Link href={`/maintenance/${r.id}`} className="block truncate text-indigo-700 hover:underline" title={`${r.name} · ${r.at.toFormat("HH:mm")}`}>
      <span className="text-slate-500">{r.at.toFormat("HH:mm")}</span> {r.name}
    </Link>
  );

  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/maintenance", label: "Preventive maintenance" }}
        title={`Maintenance calendar · ${month.toFormat("LLLL yyyy")}`}
        description={`When active schedules raise their requests and changes. Times in ${zone}.`}
        actions={
          <div className="flex gap-2">
            {nav(month.minus({ months: 1 }), "← Previous")}
            {nav(DateTime.now().setZone(zone), "This month")}
            {nav(month.plus({ months: 1 }), "Next →")}
          </div>
        }
      />

      <div className="hidden overflow-hidden rounded-lg border border-slate-200 bg-white md:block">
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
          {weekFrom(first).map((w) => (
            <div key={w} className="px-2 py-1.5">
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const key = d.toISODate()!;
            const list = byDay.get(key) ?? [];
            return (
              <div key={key} className={`min-h-24 min-w-0 border-b border-r border-slate-100 p-1.5 text-xs ${d.hasSame(month, "month") ? "" : "bg-slate-50 text-slate-400"}`}>
                <div className={`mb-1 font-medium ${key === today ? "inline-block rounded bg-indigo-600 px-1.5 text-white" : ""}`}>{d.day}</div>
                <ul className="space-y-0.5">
                  {list.slice(0, MAX_PER_DAY).map((r, i) => (
                    <li key={`${r.id}-${i}`}>{runLink(r)}</li>
                  ))}
                  {list.length > MAX_PER_DAY ? <li className="text-slate-500">+{list.length - MAX_PER_DAY} more</li> : null}
                </ul>
              </div>
            );
          })}
        </div>
      </div>

      <ul className="space-y-2 md:hidden" aria-label="Runs this month">
        {inMonth.length === 0 ? <li className="text-sm text-slate-500">No runs this month.</li> : null}
        {inMonth.map((r, i) => (
          <li key={`${r.id}-${i}`} className="rounded-md border border-slate-200 bg-white p-2 text-sm">
            <div className="text-xs text-slate-500">
              {r.at.toFormat("ccc d LLL")} · {r.kind === "CHANGE" ? "Change" : r.kind === "TASK" ? "Task" : "Request"}
            </div>
            {runLink(r)}
          </li>
        ))}
      </ul>
      {inMonth.length ? <p className="text-sm text-slate-500">{inMonth.length} run(s) this month.</p> : null}
    </div>
  );
}
