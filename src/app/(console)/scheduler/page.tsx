import Link from "next/link";
import { HomeTabs } from "@/components/home-tabs";
import { cx, listToolButton } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { myWeek, teamAvailability, weekStart } from "@/lib/scheduler";
import { appTimeZone } from "@/lib/time";

const TABS = [
  ["me", "My week"],
  ["team", "Team availability"],
] as const;

export default async function SchedulerPage({
  searchParams,
}: PageProps<"/scheduler">) {
  const user = await requireUser();
  const sp = await searchParams;
  const zone = appTimeZone();
  const tab = sp.tab === "team" ? "team" : "me";
  const start = weekStart(sp.week, zone);
  const groupId = typeof sp.group === "string" ? sp.group : "";
  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({
      tab,
      week: start.toISODate()!,
      ...(groupId ? { group: groupId } : {}),
      ...patch,
    });
    return `/scheduler?${p}`;
  };
  const range = `${start.toFormat("d LLL")} – ${start.plus({ days: 6 }).toFormat("d LLL yyyy")}`;

  return (
    <div>
      <HomeTabs bleed />
      <div className="space-y-4">
        {/* A compact title row: the title, the two views as a joined switch, the week and its arrows. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-[1.0667rem] font-normal text-sd-title">Scheduler</h1>
          <nav aria-label="Scheduler views" className="inline-flex divide-x divide-sd-input rounded border border-sd-input bg-white text-[0.8rem]">
            {TABS.map(([key, label]) => (
              <Link
                key={key}
                href={href({ tab: key })}
                aria-current={key === tab ? "page" : undefined}
                className={cx("inline-flex h-[1.6667rem] items-center px-2.5", key === tab ? "bg-indigo-50 text-indigo-700" : "text-sd-text hover:bg-slate-50")}
              >
                {label}
              </Link>
            ))}
          </nav>
          <span className="text-[0.8rem] text-sd-muted">
            The week of {range}. Days are in {zone}.
          </span>
          <nav aria-label="Weeks" className="flex flex-wrap gap-1.5 sm:ml-auto">
            <Link href={href({ week: start.minus({ weeks: 1 }).toISODate()! })} className={listToolButton}>
              ← Previous week
            </Link>
            <Link href={href({ week: weekStart(null, zone).toISODate()! })} className={listToolButton}>
              This week
            </Link>
            <Link href={href({ week: start.plus({ weeks: 1 }).toISODate()! })} className={listToolButton}>
              Next week →
            </Link>
          </nav>
        </div>
        {tab === "me" ? <MyWeek user={user} start={start} zone={zone} /> : <Team user={user} start={start} groupId={groupId} />}
      </div>
    </div>
  );
}

type Ctx = {
  user: Awaited<ReturnType<typeof requireUser>>;
  start: ReturnType<typeof weekStart>;
};

const timeLabel = (d: Date, zone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
  }).format(d);

async function MyWeek({ user, start, zone }: Ctx & { zone: string }) {
  const { days } = await myWeek(user, start);
  return (
    <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {days.map(({ day, onLeave, items }) => (
        <li
          key={day.toISODate()}
          className="rounded-lg border border-slate-200 bg-white p-3"
        >
          <h2 className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold">
            <span>{day.toFormat("cccc d LLL")}</span>
            {onLeave ? (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                On leave
              </span>
            ) : null}
          </h2>
          {items.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing scheduled.</p>
          ) : null}
          <ul className="space-y-1.5 text-sm">
            {items.map((i, n) => (
              <li key={n}>
                <span className="text-xs text-slate-500">
                  {timeLabel(i.time, zone)} · {i.kind}
                </span>
                <Link
                  href={i.href}
                  className="block truncate text-indigo-700 hover:underline"
                >
                  {i.title}
                </Link>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

async function Team({ user, start, groupId }: Ctx & { groupId: string }) {
  const [{ days, rows, more }, groups] = await Promise.all([
    teamAvailability(user, start, { groupId: groupId || undefined }),
    db.technicianGroup.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  return (
    <div className="space-y-3">
      <form className="flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="tab" value="team" />
        <input type="hidden" name="week" value={start.toISODate()!} />
        <label>
          <span className="mb-1 block text-slate-600">Group</span>
          <select
            name="group"
            defaultValue={groupId}
            className="rounded-md border border-slate-300 bg-white px-2 py-1.5"
          >
            <option value="">All technicians</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 hover:bg-slate-50">
          Show
        </button>
      </form>
      <p className="text-xs text-slate-500">
        Each day shows leave and holidays, then requests due, changes starting
        and tasks due that you can see.
      </p>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="sticky left-0 bg-slate-50 px-3 py-2">
                Technician
              </th>
              {days.map((d) => (
                <th key={d.toISODate()} className="min-w-28 px-3 py-2">
                  {d.toFormat("ccc d")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-3 py-6 text-center text-slate-500"
                >
                  No technicians.
                </td>
              </tr>
            ) : null}
            {rows.map((r) => (
              <tr key={r.id}>
                <th
                  scope="row"
                  className="sticky left-0 bg-white px-3 py-2 text-left font-medium"
                >
                  {r.name}
                </th>
                {r.days.map((c) => (
                  <td
                    key={c.date}
                    className={`px-3 py-2 align-top ${c.leave || c.holiday ? "bg-amber-50" : ""}`}
                  >
                    {c.leave ? (
                      <div className="text-xs font-medium text-amber-800">
                        On leave{c.leave.reason ? `: ${c.leave.reason}` : ""}
                      </div>
                    ) : null}
                    {c.holiday ? (
                      <div className="text-xs text-amber-800">{c.holiday}</div>
                    ) : null}
                    <div className="text-xs text-slate-600">
                      {[
                        c.due ? `${c.due} due` : "",
                        c.changes
                          ? `${c.changes} change${c.changes === 1 ? "" : "s"}`
                          : "",
                        c.tasks
                          ? `${c.tasks} task${c.tasks === 1 ? "" : "s"}`
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ") || (c.leave || c.holiday ? "" : "Free")}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more ? (
        <p className="text-sm text-slate-500">
          Showing the first 100 technicians. Choose a group to narrow the list.
        </p>
      ) : null}
    </div>
  );
}
