// Phase 435: Home is the person's own work, after the reference's Workspace: a greeting, their
// requests in four numbers, and what waits for them: approvals, tasks, reminders and announcements.
// The dashboards, which were Home until then, are at /dashboard.
import { DateTime } from "luxon";
import { AlarmClock, CalendarClock, Check, CircleCheck, ClipboardList, Megaphone, MessageSquareReply, Ticket, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { FollowButton } from "@/components/announcement-discussion";
import { Avatar } from "@/components/avatar";
import { HomeTabs } from "@/components/home-tabs";
import { Card, cx } from "@/components/ui";
import { listConsoleAnnouncements } from "@/lib/announcements";
import { requireUser } from "@/lib/auth/session";
import { avatarSrc } from "@/lib/avatar";
import { movedDashboard } from "@/lib/dashboards/href";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { pendingApprovalCount, pendingDecisions } from "@/lib/my-approvals";
import { listTasks } from "@/lib/my-tasks";
import { myReminders } from "@/lib/reminders";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { appTimeZone, formatDateTime, zoneOf } from "@/lib/time";
import { Tile } from "./dashboard-charts";
import { DrillDown } from "./dashboard-drill";
import { dashboardCtx, myCounts, myLists } from "./dashboard-widgets";
import { completeReminderAction } from "./reminders/actions";

/** Entries each list shows; its heading opens the rest. */
const SHOWN = 6;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  // A bookmark made while the dashboards were Home still opens its dashboard.
  const moved = movedDashboard(await searchParams);
  if (moved) redirect(moved);

  const scope = requestWhereFor(user, "view");
  const ctx = scope ? dashboardCtx(user, scope, await getSetting("requests")) : null;
  const [counts, waiting, approvals, tasks, reminders, announcements, me] = await Promise.all([
    ctx ? myCounts(ctx) : null,
    pendingApprovalCount(user.id),
    pendingDecisions(user.id, SHOWN),
    listTasks(user, { who: "mine", open: true }, SHOWN),
    myReminders(user.id, { take: SHOWN }),
    listConsoleAnnouncements(user),
    db.user.findUnique({ where: { id: user.id }, select: { site: { select: { name: true } } } }),
  ]);
  const lists = ctx ? myLists(ctx) : null;

  // The greeting for the time of day in the desk's time zone, and what needs the person today.
  const now = DateTime.now().setZone(appTimeZone());
  const greeting = now.hour < 12 ? "Good morning" : now.hour < 18 ? "Good afternoon" : "Good evening";
  const needs = [
    ...(counts?.myOverdue ? [plural(counts.myOverdue, "overdue request")] : []),
    ...(counts?.today ? [`${counts.today} due today`] : []),
    ...(waiting ? [`${plural(waiting, "approval")} waiting`] : []),
  ];

  return (
    <div className="min-h-[calc(100dvh-7rem)] rounded-xl bg-white shadow-card">
      <HomeTabs />
      {/* Phase 437: a number opens its requests over the page, and a task, reminder or announcement at its side. */}
      <DrillDown stamp={now.toISO()!}>
      <div className="space-y-3 p-3 md:p-4">
        <section aria-label="Welcome" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-linear-120 from-sd-hero-from to-sd-hero-to px-5 py-5 text-white md:px-6">
          <Avatar name={user.name} src={avatarSrc(user)} className="h-14 w-14 bg-white text-[1.125rem] font-semibold text-indigo-700 ring-2 ring-white/60" />
          <div className="min-w-0 flex-1">
            <h1 className="text-[1.375rem] font-semibold leading-8 tracking-[-0.015em]">
              {greeting}, {user.name.split(" ")[0]}
            </h1>
            <p className="text-[0.875rem]">{needs.length ? `You have ${new Intl.ListFormat("en-GB").format(needs)}.` : "Nothing is overdue or waiting for you."}</p>
          </div>
          <p className="text-[0.875rem] max-sm:w-full sm:text-right">
            <span className="font-medium sm:block">{now.toFormat("cccc d LLLL")}</span>
            {me?.site ? <span className="max-sm:ml-2 sm:block">{me.site.name}</span> : null}
          </p>
        </section>

        {counts && lists ? (
          <section aria-label="My requests" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Tile label="My overdue requests" value={counts.myOverdue} href={lists.myOverdue} from="oklch(52% 0.21 25)" Icon={AlarmClock} />
            <Tile label="My open requests" value={counts.mine} href={lists.mine} from="oklch(52% 0.2 262)" Icon={Ticket} />
            <Tile label="My requests due today" value={counts.today} href={lists.today} from="oklch(54% 0.16 50)" Icon={CalendarClock} />
            <Tile label="Awaiting my update" value={counts.awaiting} href={lists.awaiting} from="oklch(50% 0.2 350)" Icon={MessageSquareReply} />
          </section>
        ) : null}

        <div className="grid items-stretch gap-3 md:grid-cols-2 min-[90rem]:grid-cols-4">
          <HomeList title="Pending approvals" href="/approvals" count={waiting} Icon={CircleCheck} empty="No approvals waiting for you.">
            {approvals.map((a) => (
              <HomeRow key={a.key} href={a.href ?? `/approvals?${a.kind}=${a.number}`} title={a.title}>
                {a.what}
                {a.at ? ` · ${formatDateTime(a.at)}` : null}
              </HomeRow>
            ))}
          </HomeList>

          <HomeList title="My tasks" href="/activities" Icon={ClipboardList} empty="No open tasks.">
            {tasks.rows.slice(0, SHOWN).map((t) => (
              <HomeRow key={`${t.module}-${t.id}`} href={t.taskHref} title={t.title}>
                {t.ref || t.module}
                {t.dueAt ? <span className={cx(t.overdue && "font-medium text-red-700")}> · {t.overdue ? "overdue · " : "due "}{t.wholeDay ? dayText(t.dueAt) : formatDateTime(t.dueAt)}</span> : null}
              </HomeRow>
            ))}
          </HomeList>

          <HomeList title="My reminders" href="/reminders" Icon={AlarmClock} empty="No reminders waiting.">
            {reminders.map((r) => (
              <HomeRow
                key={r.id}
                href={`/reminders/${r.id}`}
                title={r.note}
                before={
                  <form action={completeReminderAction.bind(null, r.id)}>
                    <button
                      type="submit"
                      aria-label={`Mark as completed: ${r.note}`}
                      title="Mark as completed"
                      className="group flex h-6 w-6 items-center justify-center rounded-full border border-sd-input text-transparent hover:border-green-600 hover:text-green-700 focus-visible:text-green-700"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </form>
                }
              >
                {r.remindAt.getTime() < now.toMillis() ? <span className="font-medium text-red-700">overdue · {formatDateTime(r.remindAt, zoneOf(user))}</span> : formatDateTime(r.remindAt, zoneOf(user))}
              </HomeRow>
            ))}
          </HomeList>

          <HomeList title="Latest announcements" href="/announcements" Icon={Megaphone} empty="No announcements right now.">
            {announcements.slice(0, SHOWN).map((a) => (
              <HomeRow key={a.id} href={`/announcements/${a.id}`} title={a.title} after={<FollowButton id={a.id} where="console" following={a.followers.length > 0} title={a.title} />}>
                {formatDateTime(a.startsAt)}
              </HomeRow>
            ))}
          </HomeList>
        </div>
      </div>
      </DrillDown>
    </div>
  );
}

/** One of the four lists: its heading opens the full page; with nothing in it, a quiet line says so. */
function HomeList({ title, href, count, Icon, empty, children }: { title: string; href: string; count?: number; Icon: LucideIcon; empty: string; children: ReactNode[] }) {
  return (
    <Card role="region" aria-label={title} className="flex min-w-0 flex-col md:min-h-56 min-[90rem]:min-h-96">
      <div className="flex min-h-12 items-center gap-2 px-4">
        <h2 className="min-w-0 truncate text-[0.9375rem] font-semibold tracking-[-0.01em] text-sd-title">{title}</h2>
        {count ? <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[0.75rem] font-semibold tabular-nums text-indigo-700">{count}</span> : null}
        <Link href={href} aria-label={`${title}: view all`} className="ml-auto inline-flex min-h-6 shrink-0 items-center text-[0.8125rem] font-medium text-indigo-700 hover:underline">
          View all
        </Link>
      </div>
      {children.length ? (
        <ul className="px-4 pb-2">{children}</ul>
      ) : (
        <p className="flex flex-1 flex-col items-center justify-center gap-2 px-4 pb-8 pt-2 text-center text-[0.8125rem] text-sd-muted">
          <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-sd-canvas">
            <Icon className="h-5 w-5" strokeWidth={1.75} />
          </span>
          {empty}
        </p>
      )}
    </Card>
  );
}

function HomeRow({ href, title, before, after, children }: { href: string; title: string; before?: ReactNode; after?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 border-t border-sd-border py-2.5">
      {before}
      <div className="min-w-0 flex-1">
        <Link href={href} className="line-clamp-2 break-words text-[0.8125rem] font-medium text-sd-title hover:text-indigo-700 hover:underline">
          {title}
        </Link>
        <p className="mt-0.5 text-[0.75rem] text-sd-muted">{children}</p>
      </div>
      {after ? <div className="shrink-0">{after}</div> : null}
    </li>
  );
}
