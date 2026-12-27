import { DateTime } from "luxon";
import Link from "next/link";
import { HomeTabs } from "@/components/home-tabs";
import { cx, listToolButton } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { monthStart, myWeek, seesReasons, teamAvailability, weekStart, type TeamRow } from "@/lib/scheduler";
import { appTimeZone } from "@/lib/time";
import { firstWeekday } from "@/lib/instance";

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
  // The team tab opens on the month chart, as the reference's Tech Availability Chart does.
  const monthly = tab === "team" && sp.mode !== "week";
  const first = await firstWeekday();
  const start = weekStart(sp.week, zone, first);
  const month = monthStart(sp.month, zone);
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const filters = { group: str("group"), site: str("site"), technician: str("technician") };
  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({
      tab,
      ...(tab === "team" ? { mode: monthly ? "month" : "week" } : {}),
      ...(monthly ? { month: month.toFormat("yyyy-MM") } : { week: start.toISODate()! }),
      ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)),
      ...patch,
    });
    return `/scheduler?${p}`;
  };
  const range = monthly ? month.toFormat("LLLL yyyy") : `${start.toFormat("d LLL")} – ${start.plus({ days: 6 }).toFormat("d LLL yyyy")}`;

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
          {tab === "team" ? (
            <nav aria-label="Chart span" className="inline-flex divide-x divide-sd-input rounded border border-sd-input bg-white text-[0.8rem]">
              {(
                [
                  ["month", "Month"],
                  ["week", "Week"],
                ] as const
              ).map(([key, label]) => (
                <Link
                  key={key}
                  href={href({ mode: key })}
                  aria-current={(key === "month") === monthly ? "page" : undefined}
                  className={cx("inline-flex h-[1.6667rem] items-center px-2.5", (key === "month") === monthly ? "bg-indigo-50 text-indigo-700" : "text-sd-text hover:bg-slate-50")}
                >
                  {label}
                </Link>
              ))}
            </nav>
          ) : null}
          <span className="text-[0.8rem] text-sd-muted">
            {monthly ? range : `The week of ${range}`}. Days are in {zone}.
          </span>
          {monthly ? (
            <nav aria-label="Months" className="flex flex-wrap gap-1.5 sm:ml-auto">
              <Link href={href({ month: month.minus({ months: 1 }).toFormat("yyyy-MM") })} className={listToolButton}>
                ← Previous month
              </Link>
              <Link href={href({ month: monthStart(null, zone).toFormat("yyyy-MM") })} className={listToolButton}>
                This month
              </Link>
              <Link href={href({ month: month.plus({ months: 1 }).toFormat("yyyy-MM") })} className={listToolButton}>
                Next month →
              </Link>
            </nav>
          ) : (
            <nav aria-label="Weeks" className="flex flex-wrap gap-1.5 sm:ml-auto">
              <Link href={href({ week: start.minus({ weeks: 1 }).toISODate()! })} className={listToolButton}>
                ← Previous week
              </Link>
              <Link href={href({ week: weekStart(null, zone, first).toISODate()! })} className={listToolButton}>
                This week
              </Link>
              <Link href={href({ week: start.plus({ weeks: 1 }).toISODate()! })} className={listToolButton}>
                Next week →
              </Link>
            </nav>
          )}
        </div>
        {tab === "me" ? (
          <MyWeek user={user} start={start} zone={zone} />
        ) : (
          <Team user={user} start={monthly ? month : start} monthly={monthly} filters={filters} zone={zone} />
        )}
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
                  {i.wholeDay ? "" : `${timeLabel(i.time, zone)} · `}
                  {i.kind}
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

type Filters = { group: string; site: string; technician: string };

async function Team({ user, start, monthly, filters, zone }: Ctx & { monthly: boolean; filters: Filters; zone: string }) {
  const [{ days, rows, more }, groups, sites, technicians] = await Promise.all([
    teamAvailability(user, start, {
      groupId: filters.group || undefined,
      siteId: filters.site || undefined,
      technicianId: filters.technician || undefined,
      days: monthly ? start.daysInMonth! : 7,
    }),
    db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 }),
  ]);
  const select = "h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem]";
  return (
    <div className="space-y-3">
      <form className="flex flex-wrap items-end gap-2 text-sm">
        <input type="hidden" name="tab" value="team" />
        <input type="hidden" name="mode" value={monthly ? "month" : "week"} />
        <input type="hidden" name={monthly ? "month" : "week"} value={monthly ? start.toFormat("yyyy-MM") : start.toISODate()!} />
        <label>
          <span className="mb-1 block text-slate-600">Site</span>
          <select name="site" defaultValue={filters.site} className={select}>
            <option value="">All sites</option>
            {sites.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="mb-1 block text-slate-600">Group</span>
          <select name="group" defaultValue={filters.group} className={select}>
            <option value="">All groups</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="mb-1 block text-slate-600">Technician</span>
          <select name="technician" defaultValue={filters.technician} className={select}>
            <option value="">All technicians</option>
            {technicians.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <button className={listToolButton}>Show</button>
      </form>
      {monthly ? (
        <MonthChart user={user} days={days} rows={rows} zone={zone} />
      ) : (
        <WeekGrid days={days} rows={rows} />
      )}
      {more ? <p className="text-sm text-slate-500">Showing the first 100 technicians. Choose a site, group or technician to narrow the list.</p> : null}
    </div>
  );
}

type Day = Awaited<ReturnType<typeof teamAvailability>>["days"][number];

/**
 * The reference's Tech Availability Chart: a technician per row, a day per column. Weekends and
 * holidays are shaded, unavailability is a bar (red for leave, amber otherwise), and the number
 * is the open requests due that day. A day opens "Mark unavailability" and "View details".
 */
function MonthChart({ user, days, rows, zone }: { user: Ctx["user"]; days: Day[]; rows: TeamRow[]; zone: string }) {
  const today = DateTime.now().setZone(zone).toISODate();
  const managesLeave = seesReasons(user);
  const markHref = (r: TeamRow, date: string) =>
    managesLeave ? `/admin/leave?userId=${r.id}&date=${date}#add-leave` : r.id === user.id ? `/account?leave=${date}#my-leave` : null;
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded border border-sd-border bg-white">
        <table aria-label="Technician availability" className="min-w-full border-collapse text-[0.8rem]">
          <thead className="text-center text-sd-muted">
            <tr>
              <th rowSpan={2} className="sticky left-0 z-10 w-44 min-w-36 border-b border-sd-border bg-white px-3 py-1 text-left font-medium">
                Technician
              </th>
              {days.map((d) => (
                <th key={d.toISODate()} scope="col" className="min-w-[1.375rem] px-0 pt-1 font-normal">
                  {d.toFormat("ccccc")}
                </th>
              ))}
            </tr>
            <tr>
              {days.map((d) => (
                <th key={d.toISODate()} className={cx("border-b border-sd-border px-0 pb-1 font-medium", d.toISODate() === today && "bg-indigo-600 text-white")}>
                  {d.day}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={days.length + 1} className="px-3 py-6 text-center text-slate-500">
                  No technicians.
                </td>
              </tr>
            ) : null}
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-slate-100 hover:bg-indigo-50/40">
                <th scope="row" className="sticky left-0 z-10 max-w-44 bg-white px-3 py-1 text-left font-normal text-sd-text">
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden className={cx("h-2 w-2 shrink-0 rounded-full", r.online ? "bg-emerald-500" : "bg-slate-300")} />
                    <span className="min-w-0 truncate" title={r.name}>
                      {r.name}
                    </span>
                    <span className="sr-only">{r.online ? "(online)" : "(offline)"}</span>
                  </span>
                </th>
                {r.days.map((c, i) => {
                  const mark = markHref(r, c.date);
                  const label = [
                    `${r.name}, ${DateTime.fromISO(c.date).toFormat("d LLL")}`,
                    c.due ? `${c.due} request${c.due === 1 ? "" : "s"} due` : "",
                    c.leave ? (c.leave.isLeave ? "on leave" : "unavailable") + (c.leave.type ? ` (${c.leave.type})` : "") : "",
                    c.holiday ? `holiday: ${c.holiday}` : "",
                  ]
                    .filter(Boolean)
                    .join(", ");
                  const cell = (
                    <span className="relative flex h-6 items-center justify-center">
                      {c.due ? <span className="font-medium text-sd-text">{c.due}</span> : null}
                      {c.leave ? (
                        <span
                          data-leave={c.leave.isLeave ? "leave" : "other"}
                          className={cx("absolute inset-x-1 bottom-0.5 h-1 rounded-sm", c.leave.color ? null : c.leave.isLeave ? "bg-red-500" : "bg-amber-500")}
                          style={c.leave.color ? { backgroundColor: c.leave.color } : undefined}
                        />
                      ) : null}
                    </span>
                  );
                  return (
                    <td
                      key={c.date}
                      data-day={c.date}
                      title={[c.holiday, c.leave?.reason].filter(Boolean).join(" · ") || undefined}
                      className={cx("border-l border-slate-100 p-0 text-center", c.holiday ? "bg-sky-100" : c.weekend ? "bg-slate-100" : null)}
                    >
                      {mark || c.due ? (
                        <details className="relative">
                          <summary aria-label={label} className="cursor-pointer list-none hover:bg-indigo-100/60">
                            {cell}
                          </summary>
                          <div className={cx("absolute z-20 mt-0.5 w-44 rounded border border-sd-border bg-white py-1 text-left shadow-lg", i > r.days.length / 2 ? "right-0" : "left-0")}>
                            {mark ? (
                              <Link href={mark} className="block px-3 py-1 hover:bg-slate-50">
                                Mark unavailability
                              </Link>
                            ) : null}
                            <Link href={`/requests?technician=${r.id}&due=${c.date}`} className="block px-3 py-1 hover:bg-slate-50">
                              View details
                            </Link>
                          </div>
                        </details>
                      ) : (
                        <span aria-label={label}>{cell}</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        <span className="font-medium">Legend:</span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3 w-3 rounded-sm border border-sky-200 bg-sky-100" /> Company holiday
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3 w-3 rounded-sm border border-slate-200 bg-slate-100" /> Weekends
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-2 w-2 rounded-full bg-emerald-500" /> Online technicians
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-2 w-2 rounded-full bg-slate-300" /> Offline technicians
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-1 w-4 rounded-sm bg-red-500" /> Leave
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-1 w-4 rounded-sm bg-amber-500" /> Non-leave
        </span>
        <span>Numbers are open requests due that day.</span>
      </p>
    </div>
  );
}

/** The week view: per day, leave and holidays, then requests due, changes starting and tasks due. */
function WeekGrid({ days, rows }: { days: Day[]; rows: TeamRow[] }) {
  return (
    <>
      <p className="text-xs text-slate-500">
        Each day shows leave and holidays, then requests due, changes starting
        and tasks due that you can see.
      </p>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="border-b border-sd-border text-left text-xs font-medium text-sd-muted">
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
                        {c.leave.isLeave ? "On leave" : "Unavailable"}{c.leave.reason ? `: ${c.leave.reason}` : ""}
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
    </>
  );
}
