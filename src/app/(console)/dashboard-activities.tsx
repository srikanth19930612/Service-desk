// Phase 437: the Activities dashboard, after the reference's: a technician's place to work from. The
// numbers count open requests in the ways that call for action, each opening exactly what it counts;
// under them the requests and the tasks themselves, to tick and act on without leaving the page.
import { AlarmClock, CalendarClock, CalendarRange, CircleCheck, CirclePause, Inbox, RotateCcw, Ticket } from "lucide-react";
import { DateTime } from "luxon";
import Link from "next/link";
import { can } from "@/lib/auth/session";
import { drillRequests } from "@/lib/dashboards/drill";
import { workTasks } from "@/lib/dashboards/work-tasks";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import { getSetting } from "@/lib/settings";
import { appTimeZone } from "@/lib/time";
import { Frame, Tile } from "./dashboard-charts";
import { listHref, type WidgetCtx } from "./dashboard-widgets";
import { RequestWork } from "./dashboard-request-work";
import { TaskWork } from "./dashboard-task-work";

/** The desk's day and week around `now`: [start, end) of each, and the week as the request list's day filter. */
async function dayAndWeek(now: Date) {
  const day = DateTime.fromJSDate(now, { zone: appTimeZone() }).startOf("day");
  const first = await firstWeekday();
  const week = day.minus({ days: (day.weekday - first + 7) % 7 });
  return {
    today: { gte: day.toJSDate(), lt: day.plus({ days: 1 }).toJSDate() },
    week: { gte: week.toJSDate(), lt: week.plus({ days: 7 }).toJSDate() },
    weekDays: `${week.toISODate()}..${week.plus({ days: 6 }).toISODate()}`,
  };
}

export async function ActivityNumbers({ ctx }: { ctx: WidgetCtx }) {
  const { open } = ctx;
  const span = await dayAndWeek(ctx.now);
  const count = (where: object) => db.request.count({ where: { AND: [open, where] } });
  const [all, overdue, today, week, onHold, unassigned, reopened, approval] = await Promise.all([
    db.request.count({ where: open }),
    count(ctx.overdue),
    count({ resolutionDueAt: span.today }),
    count({ resolutionDueAt: span.week }),
    count({ status: { stopTimer: true } }),
    count({ technicianId: null }),
    count({ reopenCount: { gt: 0 } }),
    count({ approvalStatus: "PENDING" }),
  ]);
  return (
    <div role="group" aria-label="Requests at a glance" className="grid grid-cols-2 gap-3 @xl:grid-cols-4">
      <Tile label="Open" value={all} href={listHref(ctx, { view: "open" })} from="oklch(52% 0.2 262)" Icon={Ticket} />
      <Tile label="Overdue" value={overdue} href={listHref(ctx, { view: "overdue" })} from="oklch(52% 0.21 25)" Icon={AlarmClock} />
      <Tile label="Due today" value={today} href={listHref(ctx, { view: "due_today" })} from="oklch(54% 0.16 50)" Icon={CalendarClock} />
      <Tile label="Due this week" value={week} href={listHref(ctx, { view: "open", due: span.weekDays })} from="oklch(50% 0.12 80)" Icon={CalendarRange} />
      <Tile label="Unassigned" value={unassigned} href={listHref(ctx, { view: "unassigned" })} from="oklch(48% 0.24 285)" Icon={Inbox} />
      <Tile label="On hold" value={onHold} href={listHref(ctx, { view: "on_hold" })} from="oklch(45% 0.05 264)" Icon={CirclePause} />
      <Tile label="Reopened" value={reopened} href={listHref(ctx, { view: "reopened" })} from="oklch(50% 0.2 350)" Icon={RotateCcw} />
      <Tile label="Pending approval" value={approval} href={listHref(ctx, { view: "pending_approval" })} from="oklch(48% 0.13 160)" Icon={CircleCheck} />
    </div>
  );
}

export async function ActivityRequests({ ctx }: { ctx: WidgetCtx }) {
  const views = [
    { key: "open", label: "Open" },
    { key: "unassigned", label: "Unassigned" },
    { key: "overdue", label: "Overdue" },
    { key: "due_today", label: "Due today" },
  ].map((v) => ({ ...v, href: listHref(ctx, { view: v.key }) }));
  const mayClose = can(ctx.user, "requests", "close");
  const [first, closureCodes, closure] = await Promise.all([
    drillRequests(ctx.user, views[0].href, ctx.now),
    mayClose ? db.closureCode.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    getSetting("closureRules"),
  ]);
  if (!first) return null;
  return (
    <Frame dashboard={ctx.dashboard} title="Requests to work on" roomy>
      <RequestWork views={views} first={first} stamp={ctx.now.toISOString()} closureCodes={mayClose ? closureCodes : null} askAcknowledgement={closure.request.confirmAcknowledgement} />
    </Frame>
  );
}

export async function ActivityTasks({ ctx }: { ctx: WidgetCtx }) {
  const first = await workTasks(ctx.user, "mine", ctx.now);
  return (
    <Frame
      dashboard={ctx.dashboard}
      title="Tasks to work on"
      roomy
      action={
        <Link href="/activities/new" className="text-[0.8125rem] font-medium text-indigo-700 hover:underline">
          New task
        </Link>
      }
    >
      <TaskWork first={first} stamp={ctx.now.toISOString()} />
    </Frame>
  );
}
