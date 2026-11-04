import { DateTime } from "luxon";
import Link from "next/link";
import { RecordBoard } from "@/components/record-board";
import { ListScreen, listToolButton, NewSplitButton, rowTitleLink, ViewSelector } from "@/components/screens";
import { cx } from "@/components/ui";
import {
  ACTIVITY_VIEWS,
  activityView,
  createdRange,
  DENSITY,
  densityOf,
  GROUP_BY,
  groupByOf,
  modeOf,
  queueColumns,
  SHOWING,
  showingOf,
  sortDirOf,
  sortOf,
  sortQueue,
  SORTS,
  TIME_RANGES,
  timeRangeOf,
  type QueueItem,
} from "@/lib/activity-queue";
import { loadQueue, QUEUE_LIMIT } from "@/lib/activity-queue-data";
import { can, requireUser } from "@/lib/auth/session";
import { firstWeekday } from "@/lib/instance";
import { currentDateTimeFormat } from "@/lib/date-format";
import { formatDateTime, viewerTimeZone } from "@/lib/time";

const select = "h-[1.6667rem] rounded border border-sd-input bg-white px-1.5 text-[0.8rem] text-sd-text";

/**
 * The reference's Activities: the requests a technician works on and the tasks they own, in one
 * list or board, by view, kind and the time they were created.
 */
export default async function ActivitiesPage({ searchParams }: PageProps<"/activities">) {
  const user = await requireUser();
  const sp = await searchParams;
  const view = activityView(sp.view);
  const showing = showingOf(sp.showing);
  const range = timeRangeOf(sp.range);
  const mode = modeOf(sp.mode);
  const group = groupByOf(sp.group);
  const density = densityOf(sp.density);
  const sort = sortOf(sp.sort);
  const dir = sortDirOf(sp.dir);
  const zone = viewerTimeZone();
  const { from, to } = createdRange(range, DateTime.now().setZone(zone), await firstWeekday());
  const { items, more, statuses, priorities } = await loadQueue(user, { view, showing, from, to });
  const rows = sortQueue(items, sort, dir);
  const shown = (key: string, value: string) => ({ view, showing, range, mode, group, density, sort, dir, [key]: value });
  const href = (params: Record<string, string>) => `/activities?${new URLSearchParams(params)}`;
  const day = (d: Date) => DateTime.fromJSDate(d, { zone }).toFormat("d LLL yyyy");

  return (
    <ListScreen
      selector={
        <ViewSelector
          title={ACTIVITY_VIEWS[view]}
          count={`${rows.length}${more ? "+" : ""}`}
          label="Activity views"
          views={Object.entries(ACTIVITY_VIEWS).map(([key, label]) => ({ key, label, href: href(shown("view", key)) }))}
          current={view}
        />
      }
      right={
        <>
          <Link href="/scheduler" className={listToolButton}>
            Scheduler
          </Link>
          <Link href="/timesheets" className={listToolButton}>
            My timesheet
          </Link>
          <Link href="/reminders" className={listToolButton}>
            My reminders
          </Link>
          <nav aria-label="Activity layout" className="inline-flex h-[1.6667rem] items-stretch divide-x divide-sd-input rounded border border-sd-input bg-white text-[0.8rem]">
            {(["list", "board"] as const).map((m, i) => (
              <Link
                key={m}
                href={href(shown("mode", m))}
                aria-current={m === mode ? "page" : undefined}
                className={cx("inline-flex items-center px-2.5", i === 0 ? "rounded-l-[3px]" : "rounded-r-[3px]", m === mode ? "bg-indigo-50 text-indigo-700" : "text-sd-text hover:bg-slate-50")}
              >
                {m === "list" ? "List" : "Board"}
              </Link>
            ))}
          </nav>
        </>
      }
      toolbar={
        <>
          <NewSplitButton href="/activities/new" label="New activity" />
          {can(user, "requests", "create") ? (
            <Link href="/requests/new" className={listToolButton}>
              New incident
            </Link>
          ) : null}
          <form method="get" aria-label="Activity filters" className="flex flex-wrap items-center gap-2 text-[0.8rem]">
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="mode" value={mode} />
            {(
              [
                ["showing", "Showing", showing, SHOWING, true],
                ["range", "Time filter", range, TIME_RANGES, true],
                ["group", "Group by", group, GROUP_BY, mode === "board"],
                ["density", "Display density", density, DENSITY, mode === "board"],
                ["sort", "Sort by", sort, SORTS, true],
                ["dir", "Order", dir, { asc: "Ascending", desc: "Descending" }, true],
              ] as const
            ).map(([name, label, value, options, on]) =>
              on ? (
                <label key={name} className="flex items-center gap-1">
                  <span className="text-sd-muted">{label}</span>
                  <select name={name} aria-label={label} defaultValue={value} className={select}>
                    {Object.entries(options).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <input key={name} type="hidden" name={name} value={value} />
              ),
            )}
            <button className={listToolButton}>Apply</button>
          </form>
        </>
      }
      below={
        <p className="text-[0.8667rem] text-sd-muted">
          Activities created {day(from)} – {day(new Date(to.getTime() - 1))}.{more ? ` Each kind shows its newest ${QUEUE_LIMIT}; narrow the time filter to see the rest.` : ""}
        </p>
      }
    >
      {mode === "board" ? (
        <div className="px-4 py-3 md:px-6">
          <RecordBoard
            label={`Activities by ${GROUP_BY[group].toLowerCase()}`}
            columns={queueColumns(rows, group, { statuses, priorities }).map((c) => ({
              key: c.key,
              label: c.label,
              color: c.color,
              count: c.items.length,
              cards: c.items.map((i) => ({
                id: i.key,
                ref: i.cardLabel,
                title: i.title,
                href: i.href,
                color: i.priority?.color,
                colorLabel: i.priority ? `Priority: ${i.priority.name}` : undefined,
                meta: cardMeta(i, density, zone),
              })),
            }))}
          />
        </div>
      ) : (
        <table className="w-full text-[0.8667rem]">
          <thead>
            <tr className="border-y border-sd-border bg-slate-50 text-left text-[0.8rem] text-sd-label">
              <th className="px-4 py-2 font-normal md:px-6">Activity</th>
              <th className="w-44 px-4 py-2 font-normal">Due By</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.key} className="border-b border-sd-border align-top">
                <td className="px-4 py-2 md:px-6">
                  <Link href={i.href} className={rowTitleLink}>
                    {i.ref ? <span className="text-sd-label">{i.ref} </span> : null}
                    {i.title}
                  </Link>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-[0.8rem] text-sd-muted">
                    <span>By {i.createdBy}</span>
                    <span>On {formatDateTime(i.createdAt, zone)}</span>
                    {i.kind === "task" ? <span>Associated Module: {i.module}</span> : null}
                    <span>Status : {i.statusLabel}</span>
                    <span>Priority : {i.priority?.name ?? "Unassigned"}</span>
                    {i.record ? (
                      <Link href={i.record.href} className="text-indigo-700 hover:underline">
                        {i.record.label}
                      </Link>
                    ) : null}
                  </div>
                </td>
                <td className="px-4 py-2">
                  <DueBy item={i} zone={zone} />
                </td>
              </tr>
            ))}
            {!rows.length ? (
              <tr>
                <td colSpan={2} className="px-4 py-6 text-center text-sd-muted md:px-6">
                  No activities here.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      )}
    </ListScreen>
  );
}

/** The reference's due date: a small calendar leaf and the weekday and time, red when late. */
function DueBy({ item, zone }: { item: QueueItem; zone: string }) {
  if (!item.dueAt) return <span className="text-sd-muted">—</span>;
  const d = DateTime.fromJSDate(item.dueAt, { zone });
  // The time on the 24-hour clock when the person's date format uses one.
  const pattern = currentDateTimeFormat();
  const clock = pattern !== "default" && pattern.includes("H") ? "HH:mm" : "h:mm a";
  const tone = item.done ? "text-sd-muted border-slate-300" : item.overdue ? "text-red-700 border-red-300" : "text-green-700 border-green-300";
  return (
    <div className={cx("flex items-center gap-2", tone)} title={item.overdue ? "Overdue" : undefined}>
      <span className={cx("flex w-9 flex-col items-center rounded border leading-tight", tone)} aria-hidden>
        <span className="text-[0.6rem] font-semibold uppercase">{d.toFormat("LLL")}</span>
        <span className="text-[0.9rem] font-semibold">{d.day}</span>
      </span>
      <span className="text-[0.8rem] leading-tight">
        <span className="sr-only">Due {d.toFormat("d LLL yyyy")}, </span>
        {d.toFormat("ccc")} by
        <br />
        {d.toFormat(clock)}
        {item.overdue ? <span className="sr-only"> (overdue)</span> : null}
      </span>
    </div>
  );
}

function cardMeta(i: QueueItem, density: "compact" | "comfort", zone: string) {
  const base = `${i.createdBy} · ${formatDateTime(i.createdAt, zone)} · ${i.priority?.name ?? "No priority"} · ${i.owner ?? "Unassigned"}`;
  if (density === "compact") return base;
  return `${base} · ${i.statusLabel}${i.dueAt ? ` · Due ${formatDateTime(i.dueAt, zone)}${i.overdue ? " (overdue)" : ""}` : ""}${i.record ? ` · ${i.record.label}` : ""}`;
}
