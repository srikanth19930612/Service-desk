import Link from "next/link";
import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import { Badge, Card, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { occurrences } from "@/lib/changes/windows";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { daysAgo, appTimeZone } from "@/lib/time";

const SPANS = { 14: "2 weeks", 30: "30 days", 90: "90 days" } as const;

export default async function ChangeCalendarPage({ searchParams }: PageProps<"/changes/calendar">) {
  const user = await requireUser();
  const scope = changeWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const span = Number((await searchParams).days) in SPANS ? Number((await searchParams).days) : 30;
  const from = daysAgo(1);
  const to = new Date(from.getTime() + (span + 1) * 86_400_000);
  const [changes, windows, settings, site] = await Promise.all([
    db.change.findMany({
      where: { AND: [scope, { completedAt: null, scheduledStart: { lt: to }, scheduledEnd: { gt: from } }] },
      orderBy: { scheduledStart: "asc" },
      include: { changeType: { select: { name: true, color: true } }, status: { select: { name: true } } },
      take: 500,
    }),
    db.changeWindow.findMany({ where: { isActive: true } }),
    getSetting("itsm"),
    db.site.findFirst({ select: { timeZone: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const zone = site?.timeZone ?? appTimeZone();
  type Entry = { start: Date; end: Date; kind: "change" | "FREEZE" | "MAINTENANCE"; title: string; href?: string; color?: string | null; note?: string };
  const entries: Entry[] = [
    ...changes.map((c) => ({
      start: c.scheduledStart!,
      end: c.scheduledEnd!,
      kind: "change" as const,
      title: `${settings.changePrefix}${c.number} ${c.title}`,
      href: `/changes/${c.number}`,
      color: c.changeType?.color,
      note: [c.changeType?.name, c.status.name].filter(Boolean).join(" · "),
    })),
    ...windows.flatMap((w) => occurrences(w, from, to).map((o) => ({ ...o, kind: w.kind, title: w.name }))),
  ].sort((a, b) => a.start.getTime() - b.start.getTime());

  const byDay = new Map<string, Entry[]>();
  for (const e of entries) {
    const key = DateTime.fromJSDate(e.start, { zone }).toISODate()!;
    byDay.set(key, [...(byDay.get(key) ?? []), e]);
  }
  const fmt = (d: Date) => DateTime.fromJSDate(d, { zone }).toFormat("d LLL HH:mm");

  return (
    <div>
      <Link href="/changes" className="text-sm text-indigo-700 hover:underline">
        ← Changes
      </Link>
      <PageHeader title="Change calendar" description={`Scheduled changes and freeze / maintenance windows, shown in ${zone}.`} />
      <nav className="mb-4 flex gap-1 text-sm" aria-label="Period">
        {Object.entries(SPANS).map(([d, label]) => (
          <Link key={d} href={`/changes/calendar?days=${d}`} className={`rounded-md px-2.5 py-1 ${Number(d) === span ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}>
            {label}
          </Link>
        ))}
      </nav>
      {byDay.size === 0 ? <p className="text-sm text-slate-500">Nothing scheduled in this period.</p> : null}
      <div className="space-y-3">
        {[...byDay.entries()].map(([day, list]) => (
          <Card key={day} className="p-4">
            <h2 className="mb-2 text-sm font-semibold">{DateTime.fromISO(day, { zone }).toFormat("cccc d LLLL yyyy")}</h2>
            <ul className="space-y-1.5 text-sm">
              {list.map((e, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <span className="w-48 shrink-0 text-xs text-slate-500 tabular-nums">
                    {fmt(e.start)} – {fmt(e.end)}
                  </span>
                  {e.kind === "change" ? (
                    <>
                      <Badge color={e.color}>Change</Badge>
                      <Link href={e.href!} className="text-indigo-700 hover:underline">
                        {e.title}
                      </Link>
                      <span className="text-xs text-slate-500">{e.note}</span>
                    </>
                  ) : (
                    <>
                      <Badge color={e.kind === "FREEZE" ? "#dc2626" : "#16a34a"}>{e.kind === "FREEZE" ? "Freeze" : "Maintenance"}</Badge>
                      <span>{e.title}</span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
