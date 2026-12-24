import { SlidersHorizontal } from "lucide-react";
import { DateTime } from "luxon";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { HomeTabs } from "@/components/home-tabs";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { ListScreen, listToolButton, NewSplitButton, rowTitleLink, ViewSelector } from "@/components/screens";
import { SortableTable } from "@/components/sortable-table";
import { cx } from "@/components/ui";
import {
  ACTIVITY_VIEWS,
  activityView,
  createdRange,
  DENSITY,
  densityOf,
  GROUP_BY,
  groupByOf,
  listDetail,
  modeOf,
  onWholeDays,
  queueColumns,
  UNASSIGNED,
  SHOWING,
  showingOf,
  sortDirOf,
  sortOf,
  sortQueue,
  SORTS,
  TIME_RANGES,
  timeRangeOf,
  whenText,
  type QueueItem,
} from "@/lib/activity-queue";
import { loadQueue, QUEUE_LIMIT } from "@/lib/activity-queue-data";
import { can, requireUser } from "@/lib/auth/session";
import { arrangeColumns, type BoardPrefs } from "@/lib/board-columns";
import { boardPrefsFor } from "@/lib/board-columns-store";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import { currentDateTimeFormat } from "@/lib/date-format";
import { listColumnsFor } from "@/lib/list-columns-store";
import { getSetting } from "@/lib/settings";
import { formatDateTime, viewerTimeZone } from "@/lib/time";
import { saveBoardColumnsAction } from "./actions";
import { ActivityBoard, ColumnSearch, type RequestStatusAsk } from "./activity-board";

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
  const [{ items, more, statuses, priorities, owners }, details, prefs] = await Promise.all([
    loadQueue(user, { view, showing, from, to }),
    listColumnsFor(user.id, "activities"),
    boardPrefsFor(user.id, group),
  ]);
  const rows = sortQueue(items, sort, dir, zone);
  const standard = queueColumns(rows, group, { statuses, priorities, owners });
  const board = mode === "board" ? arrangeColumns(standard, prefs) : [];
  const dialog = mode === "board" && group === "status" ? await requestStatusDialog() : null;
  const shown = (key: string, value: string) => ({ view, showing, range, mode, group, density, sort, dir, [key]: value });
  const href = (params: Record<string, string>) => `/activities?${new URLSearchParams(params)}`;
  const day = (d: Date) => DateTime.fromJSDate(d, { zone }).toFormat("d LLL yyyy");

  return (
    <ListScreen
      // Phase 406: Tasks is one of the Home tabs, so the row of tabs shows here as on its neighbours.
      above={<HomeTabs />}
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
          {/* Phase 406: the Scheduler and Reminders are tabs above now; the timesheet is not. */}
          <Link href="/timesheets" className={listToolButton}>
            My timesheet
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
          {mode === "list" ? <ListColumnsMenu list="activities" shown={details} /> : <ManageColumns group={group} columns={standard} prefs={prefs} />}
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
          <ActivityBoard
            label={`Activities by ${GROUP_BY[group].toLowerCase()}`}
            group={group}
            ask={dialog?.ask ?? {}}
            reasonRequired={dialog?.reasonRequired ?? false}
            closureCodes={dialog?.closureCodes ?? []}
            askAcknowledgement={dialog?.askAcknowledgement ?? false}
            columns={board.map((c) => ({
              key: c.key,
              label: c.label,
              color: c.color,
              pinned: c.pinned,
              cards: c.items.map((i) => ({
                key: i.key,
                source: i.source,
                id: i.id,
                ref: i.cardLabel,
                title: i.title,
                href: i.href,
                color: i.priority?.color,
                colorLabel: i.priority ? `Priority: ${i.priority.name}` : undefined,
                meta: cardMeta(i, density, zone),
                fcr: i.fcr,
              })),
            }))}
            statuses={dialog?.statuses ?? []}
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
                    {details.map((d) => (
                      <span key={d.key}>
                        {d.label} : {listDetail(i, d.key, zone)}
                      </span>
                    ))}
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

/**
 * What a request's status dialog on the board asks, per status column: the closure details for a
 * completed status, and a reason when the request settings ask for one on that status.
 */
async function requestStatusDialog() {
  const [statuses, settings, closureRules, closureCodes] = await Promise.all([
    db.status.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, statusType: true, stopTimer: true } }),
    getSetting("requests"),
    getSetting("closureRules"),
    db.closureCode.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const ask: RequestStatusAsk = {};
  for (const s of statuses) {
    const completed = s.statusType === "COMPLETED";
    const asksReason = settings.statusChangeReason === "ANY" || (settings.statusChangeReason === "ON_HOLD" && s.stopTimer && !completed);
    ask[s.name.toLocaleLowerCase()] = { completed, asksReason };
  }
  return {
    ask,
    reasonRequired: settings.statusReasonRequired,
    closureCodes: closureCodes.map((c) => ({ value: c.id, label: c.name })),
    askAcknowledgement: closureRules.request.confirmAcknowledgement,
    statuses: statuses.map((s) => ({ value: s.id, label: s.name })),
  };
}

const MANAGE_TITLE = { status: "Manage Status", priority: "Manage Priority", owner: "Manage Owner/Technician", module: "Manage Module" } as const;

/**
 * The reference's Manage panel for the board's columns: search, pin, put in order and (owners)
 * remove or add back; kept for the person, per grouping.
 */
function ManageColumns({ group, columns, prefs }: { group: keyof typeof MANAGE_TITLE; columns: { key: string; label: string; items: unknown[] }[]; prefs: BoardPrefs }) {
  const pinned = new Set(prefs.pinned);
  const hidden = new Set(prefs.hidden);
  const arranged = arrangeColumns(columns, { ...prefs, hidden: [] });
  return (
    <details data-menu="manage-columns" className="relative">
      <summary title={MANAGE_TITLE[group]} aria-label={MANAGE_TITLE[group]} className="inline-flex h-[1.6667rem] w-[1.6667rem] cursor-pointer list-none items-center justify-center rounded text-slate-600 hover:bg-slate-100">
        <SlidersHorizontal className="h-4 w-4" aria-hidden />
      </summary>
      <div className="absolute left-0 z-30 mt-1 w-80 rounded-md border border-sd-border bg-white p-3 text-[0.8667rem] shadow-lg">
        <p className="mb-2 font-semibold">{MANAGE_TITLE[group]}</p>
        <ActionForm action={saveBoardColumnsAction.bind(null, group)} hideSubmit className="space-y-1">
          <ColumnSearch label={`Search ${GROUP_BY[group]}`} />
          <SortableTable
            head={group === "owner" ? ["Column", "Pin", "Show"] : ["Column", "Pin"]}
            rows={arranged.map((c) => ({
              key: c.key,
              label: c.label,
              cells: [
                <span key="n" className="flex items-center justify-between gap-2">
                  <input type="hidden" name="key" value={c.key} />
                  {c.label}
                  <span className="rounded-full bg-slate-100 px-1.5 text-xs tabular-nums text-slate-600">{c.items.length}</span>
                </span>,
                <input key="p" type="checkbox" name="pinned" value={c.key} defaultChecked={pinned.has(c.key)} aria-label={`Pin ${c.label}`} />,
                ...(group === "owner" ? [<input key="s" type="checkbox" name="shown" value={c.key} defaultChecked={!hidden.has(c.key)} disabled={c.key === UNASSIGNED} aria-label={`Show ${c.label}`} />] : []),
              ],
            }))}
          />
          {group === "owner" ? <input type="hidden" name="shown" value={UNASSIGNED} /> : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <button className={listToolButton}>Save</button>
            <button name="op" value="sort" className={listToolButton}>
              Sort by name
            </button>
            <button name="op" value="reset" className={listToolButton}>
              Reset
            </button>
          </div>
        </ActionForm>
      </div>
    </details>
  );
}

/** The reference's due date: a small calendar leaf and the weekday and time, red when late. A project task is due on a day: no time. */
function DueBy({ item, zone }: { item: QueueItem; zone: string }) {
  if (!item.dueAt) return <span className="text-sd-muted">—</span>;
  const wholeDay = onWholeDays(item);
  const d = DateTime.fromJSDate(item.dueAt, { zone: wholeDay ? "UTC" : zone });
  // The time on the 24-hour clock when the person's date format uses one.
  const pattern = currentDateTimeFormat();
  const clock = pattern !== "default" && pattern.includes("H") ? "HH:mm" : "h:mm a";
  const tone = item.done ? "text-sd-muted border-slate-300" : item.overdue ? "text-red-700 border-red-300" : "text-green-700 border-green-300";
  return (
    <div className={cx("flex items-center gap-2", tone)} title={item.overdue ? "Overdue" : undefined}>
      <span className={cx("flex w-9 flex-col items-center rounded border leading-tight", tone)} aria-hidden>
        <span className="text-[0.75rem] font-semibold uppercase">{d.toFormat("LLL")}</span>
        <span className="text-[0.9rem] font-semibold">{d.day}</span>
      </span>
      <span className="text-[0.8rem] leading-tight">
        <span className="sr-only">Due {d.toFormat("d LLL yyyy")}, </span>
        {wholeDay ? (
          d.toFormat("ccc")
        ) : (
          <>
            {d.toFormat("ccc")} by
            <br />
            {d.toFormat(clock)}
          </>
        )}
        {item.overdue ? <span className="sr-only"> (overdue)</span> : null}
      </span>
    </div>
  );
}

function cardMeta(i: QueueItem, density: "compact" | "comfort", zone: string) {
  const base = `${i.createdBy} · ${formatDateTime(i.createdAt, zone)} · ${i.priority?.name ?? "No priority"} · ${i.owner ?? "Unassigned"}`;
  if (density === "compact") return base;
  return `${base} · ${i.statusLabel}${i.dueAt ? ` · Due ${whenText(i, i.dueAt, zone)}${i.overdue ? " (overdue)" : ""}` : ""}${i.record ? ` · ${i.record.label}` : ""}`;
}
