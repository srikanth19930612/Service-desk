import Link from "next/link";
import { ButtonLink, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { weekDays, weekStart } from "@/lib/scheduler";
import { appTimeZone, formatDuration } from "@/lib/time";
import { canSeeOthers, timesheet } from "@/lib/timesheets";
import { firstWeekday } from "@/lib/instance";

const hours = (m: number) => (m ? formatDuration(m) : "");

export default async function TimesheetsPage({ searchParams }: PageProps<"/timesheets">) {
  const user = await requireUser();
  const sp = await searchParams;
  const zone = appTimeZone();
  const first = await firstWeekday();
  const start = weekStart(sp.week, zone, first);
  const others = canSeeOthers(user);
  const techId = others && typeof sp.tech === "string" && sp.tech ? sp.tech : user.id;
  const [sheet, techs, who] = await Promise.all([
    timesheet(user, techId, start),
    others ? db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
    db.user.findUnique({ where: { id: techId }, select: { name: true } }),
  ]);
  const days = weekDays(start);
  const qs = (patch: Record<string, string>) => `?${new URLSearchParams({ week: start.toISODate()!, ...(techId !== user.id ? { tech: techId } : {}), ...patch })}`;

  return (
    <div className="space-y-4">
      <PageHeader
        title={techId === user.id ? "My timesheet" : `Timesheet: ${who?.name ?? "Technician"}`}
        description={`Time logged in the week of ${start.toFormat("d LLL yyyy")}, from request worklogs and time on problems, changes, releases and projects. Days are in ${zone}.`}
        actions={
          <ButtonLink href={`/timesheets/export${qs({})}`} variant="secondary" prefetch={false}>
            Export CSV
          </ButtonLink>
        }
      />
      <div className="flex flex-wrap items-end justify-between gap-3 text-sm">
        {others ? (
          <form className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="week" value={start.toISODate()!} />
            <label>
              <span className="mb-1 block text-slate-600">Technician</span>
              <select name="tech" defaultValue={techId} className="rounded-md border border-slate-300 bg-white px-2 py-1.5">
                {techs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 hover:bg-slate-50">Show</button>
          </form>
        ) : (
          <span />
        )}
        <nav aria-label="Weeks" className="flex flex-wrap gap-2">
          <Link href={`/timesheets${qs({ week: start.minus({ weeks: 1 }).toISODate()! })}`} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 hover:bg-slate-50">
            ← Previous week
          </Link>
          <Link href={`/timesheets${qs({ week: weekStart(null, zone, first).toISODate()! })}`} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 hover:bg-slate-50">
            This week
          </Link>
          <Link href={`/timesheets${qs({ week: start.plus({ weeks: 1 }).toISODate()! })}`} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 hover:bg-slate-50">
            Next week →
          </Link>
        </nav>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Record</th>
              {days.map((d) => (
                <th key={d.toISODate()} className="px-3 py-2 text-right">
                  {d.toFormat("ccc d")}
                </th>
              ))}
              <th className="px-3 py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sheet.rows.length === 0 && !sheet.hidden.some(Boolean) ? (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-slate-500">
                  No time logged this week.
                </td>
              </tr>
            ) : null}
            {sheet.rows.map((r) => (
              <tr key={r.key}>
                <td className="px-3 py-2">
                  <Link href={r.href} className="text-indigo-700 hover:underline">
                    <span className="text-slate-500">{r.ref}</span> {r.title}
                  </Link>
                  <div className="text-xs text-slate-500">{r.module}</div>
                </td>
                {r.minutes.map((m, i) => (
                  <td key={i} className="px-3 py-2 text-right tabular-nums">
                    {hours(m)}
                  </td>
                ))}
                <td className="px-3 py-2 text-right font-medium tabular-nums">{hours(r.total)}</td>
              </tr>
            ))}
            {sheet.hidden.some(Boolean) ? (
              <tr>
                <td className="px-3 py-2 text-slate-500">Records you cannot open</td>
                {sheet.hidden.map((m, i) => (
                  <td key={i} className="px-3 py-2 text-right tabular-nums text-slate-500">
                    {hours(m)}
                  </td>
                ))}
                <td className="px-3 py-2 text-right tabular-nums text-slate-500">{hours(sheet.hidden.reduce((a, b) => a + b, 0))}</td>
              </tr>
            ) : null}
          </tbody>
          <tfoot className="border-t border-slate-200 bg-slate-50 font-medium">
            <tr>
              <td className="px-3 py-2">Total</td>
              {sheet.perDay.map((m, i) => (
                <td key={i} className="px-3 py-2 text-right tabular-nums">
                  {hours(m)}
                </td>
              ))}
              <td className="px-3 py-2 text-right tabular-nums">{hours(sheet.total) || "0m"}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
