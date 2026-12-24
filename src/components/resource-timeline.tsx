// Phase 150: a project's resource timeline (the reference's Resource Management): a row per
// member with the load of their open tasks against the working time shown, flags with the time
// free or over, and the tasks as bars. The settings travel in the address.
import Link from "next/link";
import type { CSSProperties } from "react";
import { TASK_STATUS_LABEL } from "@/lib/activities";
import {
  BAR_COLOURS,
  barColourOf,
  CATEGORICAL,
  FREE,
  hoursOf,
  MAX_MEMBERS,
  NEUTRAL,
  OTHER,
  OVER,
  RESOURCE_ZOOMS,
  STATUS_COLOUR,
  type BarColour,
  type CellKind,
  type PlanRow,
  type PlanTask,
  type ResourceWindow,
} from "@/lib/projects/resource-plan";
import { dayText } from "@/lib/history-values";
import { formatDateTime, formatDuration } from "@/lib/time";

export type TimelineTask = PlanTask & {
  title: string;
  /** The scheduled start and end as kept: calendar days. */
  days: { start: Date | null; due: Date | null };
  actualStart: Date | null;
  actualEnd: Date | null;
  taskTypeId: string | null;
  owner: { name: string } | null;
  milestone: { title: string } | null;
  priority: { name: string; color: string | null } | null;
};

// Wide enough to read: an hour, a day of a week, a day of four weeks, a day of two months.
const CELL_PX = { hours: 56, days: 140, weeks: 32, months: 22 } as const;
const LANE_PX = 26;
const FLAG_PX = 18;
const statusLabel = (s: string) => TASK_STATUS_LABEL[s as keyof typeof TASK_STATUS_LABEL] ?? s;
// Translucent, so they read on the light and the dark canvas alike.
const CELL_STYLE: Record<CellKind, CSSProperties> = {
  working: {},
  nonworking: { background: "rgb(148 163 184 / 0.14)" },
  weekend: { background: "repeating-linear-gradient(135deg, rgb(148 163 184 / 0.12) 0 4px, rgb(148 163 184 / 0.32) 4px 6px)" },
  holiday: { background: "repeating-linear-gradient(135deg, rgb(244 63 94 / 0.08) 0 4px, rgb(244 63 94 / 0.3) 4px 6px)" },
};
const KIND_LABEL: Record<CellKind, string> = { working: "Working time", nonworking: "Non-working time", weekend: "Weekend", holiday: "Holiday" };

export function ResourceTimeline({
  base,
  win,
  rows,
  colour,
  unassigned,
  unscheduled,
  members,
  chosen,
  types,
  priorities,
  zone,
}: {
  /** The tab's address, without the settings. */
  base: string;
  win: ResourceWindow;
  rows: PlanRow<TimelineTask>[];
  colour: BarColour;
  unassigned: boolean;
  unscheduled: boolean;
  members: { id: string; name: string }[];
  chosen: string[];
  types: { id: string; name: string }[];
  priorities: { name: string; color: string | null }[];
  zone: string;
}) {
  const query = (on?: string) => {
    const q = new URLSearchParams({ zoom: win.zoom, colour });
    if (on) q.set("on", on);
    if (unassigned) q.set("unassigned", "1");
    if (unscheduled) q.set("unscheduled", "1");
    for (const m of chosen) q.append("m", m);
    return `${base}&${q}`;
  };
  const width = win.cells.length * CELL_PX[win.zoom];
  const select = "rounded border border-slate-300 bg-white px-2 py-1 text-sm";
  const legend =
    colour === "priority"
      ? [...priorities.map((p) => ({ colour: p.color || NEUTRAL, label: p.name })), { colour: NEUTRAL, label: "Not assigned" }]
      : colour === "status"
        ? (["OPEN", "IN_PROGRESS", "ON_HOLD"] as const).map((s) => ({ colour: STATUS_COLOUR[s], label: statusLabel(s) }))
        : colour === "type"
          ? [
              ...types.slice(0, CATEGORICAL.length).map((t, i) => ({ colour: CATEGORICAL[i], label: t.name })),
              ...(types.length > CATEGORICAL.length ? [{ colour: OTHER, label: "Other task types" }] : []),
              { colour: NEUTRAL, label: "No task type" },
            ]
          : [];
  return (
    <div className="space-y-3">
      <form method="get" aria-label="Resource settings" className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="tab" value="resources" />
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">Zoom</span>
          <select name="zoom" defaultValue={win.zoom} className={select}>
            {RESOURCE_ZOOMS.map((z) => (
              <option key={z.value} value={z.value}>
                {z.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">Bar colour</span>
          <select name="colour" defaultValue={colour} className={select}>
            {BAR_COLOURS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">From</span>
          <input type="date" name="on" defaultValue={win.anchor} className={select} />
        </label>
        <label className="flex items-center gap-1.5 pb-1">
          <input type="checkbox" name="unassigned" value="1" defaultChecked={unassigned} /> Unassigned
        </label>
        <label className="flex items-center gap-1.5 pb-1">
          <input type="checkbox" name="unscheduled" value="1" defaultChecked={unscheduled} /> Unscheduled
        </label>
        {members.length ? (
          <details className="relative pb-1" open={chosen.length > 0}>
            <summary className="cursor-pointer text-indigo-700">Project members{chosen.length ? ` (${chosen.length})` : ""}</summary>
            <fieldset className="mt-1 flex max-w-xl flex-wrap gap-x-3 gap-y-1">
              <legend className="sr-only">Project members ({MAX_MEMBERS} at most)</legend>
              {members.map((m) => (
                <label key={m.id} className="flex items-center gap-1">
                  <input type="checkbox" name="m" value={m.id} defaultChecked={chosen.includes(m.id)} /> {m.name}
                </label>
              ))}
              <span className="w-full text-xs text-slate-500">Up to {MAX_MEMBERS}; none picked shows everyone.</span>
            </fieldset>
          </details>
        ) : null}
        <button className="rounded border border-slate-300 px-3 py-1 hover:bg-slate-50">Apply</button>
      </form>

      <nav aria-label="Resource period" className="flex items-center gap-2 text-sm">
        <Link href={query(win.previous)} className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-50" aria-label="Previous period">
          ‹
        </Link>
        <h3 className="font-medium text-slate-800">{win.title}</h3>
        <Link href={query(win.next)} className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-50" aria-label="Next period">
          ›
        </Link>
        <Link href={query()} className="text-indigo-700 hover:underline">
          Today
        </Link>
      </nav>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <div role="group" aria-label="Resource timeline" style={{ minWidth: `calc(11rem + ${width}px)` }}>
          <div className="sticky top-0 z-10 flex border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
            <div className="sticky left-0 z-10 w-44 shrink-0 border-r border-slate-200 bg-slate-50 p-2 font-medium">Member</div>
            <div className="flex-1">
              {win.groups.length ? (
                <div className="flex border-b border-slate-200">
                  {win.groups.map((g) => (
                    <div key={g.label} className="truncate border-r border-slate-200 px-1 py-0.5 text-center" style={{ width: `${(g.span / win.cells.length) * 100}%` }}>
                      {g.label}
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="flex">
                {win.cells.map((c) => (
                  <div key={c.start.toISOString()} className="flex-1 truncate border-r border-slate-200 px-0.5 py-0.5 text-center" title={KIND_LABEL[c.kind]}>
                    {c.label}
                  </div>
                ))}
              </div>
            </div>
          </div>
          {rows.map((r) => {
            const height = FLAG_PX + r.lanes * LANE_PX + 6;
            const load = r.capacity === null ? `Load – ${hoursOf(r.load)} h` : `Load – ${hoursOf(r.load)}/${hoursOf(r.capacity)} h`;
            return (
              <section key={r.key} aria-label={`${r.label}: ${load.replace("Load – ", "load ")}`} className="border-b border-slate-200 last:border-b-0">
                <div className="flex">
                  <div className="sticky left-0 z-[5] w-44 shrink-0 border-r border-slate-200 bg-white p-2 text-sm">
                    <div className="truncate font-medium text-slate-800">{r.key === "none" ? `${r.count} ${r.label}` : r.label}</div>
                    <div className={`text-xs ${r.capacity !== null && r.load > r.capacity ? "font-medium text-red-700" : "text-slate-500"}`}>{load}</div>
                  </div>
                  <div className="relative flex-1" style={{ height }}>
                    <div aria-hidden className="absolute inset-0 flex">
                      {win.cells.map((c) => (
                        <div key={c.start.toISOString()} className="flex-1 border-r border-slate-100" style={CELL_STYLE[c.kind]} />
                      ))}
                    </div>
                    {r.flags.map((f) => (
                      <span
                        key={f.left}
                        className="absolute top-0.5 whitespace-nowrap border-l-2 pl-1 text-[0.75rem] leading-4 text-slate-700"
                        style={{ left: `${f.left}%`, borderColor: f.over ? OVER : FREE }}
                      >
                        {f.over ? `${formatDuration(f.over)} over` : `${formatDuration(f.free)} free`}
                      </span>
                    ))}
                    {r.bars.map((b) => {
                      const t = b.task;
                      const { colour: fill, label } = barColourOf(colour, t, types, statusLabel);
                      const [from, to] = [dayText(t.days.start), dayText(t.days.due)];
                      const span = from === to ? from : `${from} – ${to}`;
                      const tip = [
                        t.title,
                        `Status: ${statusLabel(t.status)} · Priority: ${t.priority?.name ?? "Not assigned"}`,
                        `Scheduled: ${span}`,
                        `Actual: ${t.actualStart ? `${formatDateTime(t.actualStart, zone)} – ${t.actualEnd ? formatDateTime(t.actualEnd, zone) : "…"}` : "—"}`,
                        `Owned by: ${t.owner?.name ?? "No one"}`,
                        `Milestone: ${t.milestone?.title ?? "None"}`,
                      ].join("\n");
                      return (
                        <Link
                          key={t.id}
                          href={`/tasks/project/${t.id}`}
                          title={tip}
                          aria-label={`${t.title}, ${span}${colour === "none" ? "" : `, ${label}`}`}
                          className="absolute flex items-center overflow-hidden whitespace-nowrap rounded-sm border-l-4 px-1 text-xs text-slate-800 hover:ring-2 hover:ring-indigo-300"
                          style={{ left: `${b.left}%`, width: `max(${b.width}%, 6px)`, top: FLAG_PX + b.lane * LANE_PX, height: LANE_PX - 4, borderColor: fill, background: `${fill}33` }}
                        >
                          {b.cutStart ? "‹ " : ""}
                          {t.title}
                          {b.cutEnd ? " ›" : ""}
                        </Link>
                      );
                    })}
                  </div>
                </div>
                {unscheduled && r.unscheduled.length ? (
                  <p className="border-t border-dashed border-slate-200 px-2 py-1 text-xs text-slate-600">
                    Unscheduled:{" "}
                    {r.unscheduled.map((t, i) => (
                      <span key={t.id}>
                        {i ? ", " : ""}
                        <Link href={`/tasks/project/${t.id}`} className="text-indigo-700 hover:underline">
                          {t.title}
                        </Link>
                      </span>
                    ))}
                  </p>
                ) : null}
              </section>
            );
          })}
          {rows.length ? null : <p className="p-4 text-sm text-slate-500">No members to show.</p>}
        </div>
      </div>

      <section aria-label="Legend" className="flex flex-wrap gap-x-8 gap-y-2 text-xs text-slate-600">
        <div>
          <h4 className="mb-1 font-medium text-slate-700">Load</h4>
          <ul className="space-y-0.5">
            <li className="border-l-2 pl-1" style={{ borderColor: FREE }}>
              Time free
            </li>
            <li className="border-l-2 pl-1" style={{ borderColor: OVER }}>
              Time over (tasks overlap)
            </li>
          </ul>
        </div>
        <div>
          <h4 className="mb-1 font-medium text-slate-700">Timeline</h4>
          <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
            {(Object.keys(KIND_LABEL) as CellKind[]).map((k) => (
              <li key={k} className="flex items-center gap-1">
                <span aria-hidden className="inline-block h-3 w-4 border border-slate-300" style={CELL_STYLE[k]} />
                {KIND_LABEL[k]}
              </li>
            ))}
          </ul>
        </div>
        {legend.length ? (
          <div>
            <h4 className="mb-1 font-medium text-slate-700">Bar colours ({BAR_COLOURS.find((c) => c.value === colour)!.label})</h4>
            <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
              {legend.map((l) => (
                <li key={l.label} className="flex items-center gap-1">
                  <span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={{ background: l.colour }} />
                  {l.label}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </div>
  );
}
