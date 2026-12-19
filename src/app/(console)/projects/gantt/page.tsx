import Link from "next/link";
import { redirect } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { ChevronDown, ChevronRight, Settings, X } from "lucide-react";
import { ScrollToToday } from "@/components/gantt-scroll";
import { Button, Input, PageHeader, Select, cx, menuItem } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { GANTT_PROJECT_CAP, GANTT_VIEWS, ganttProjects, type GanttProject, type GanttView } from "@/lib/projects/gantt-data";
import {
  DAY_PX,
  GANTT_BASES,
  GANTT_ZOOMS,
  TASK_FILTERS,
  barColumns,
  dayLabel,
  durationDays,
  ganttBasis,
  ganttZoom,
  headerCells,
  holidayTest,
  isWeekend,
  isoDay,
  spanDays,
  taskFilter,
  taskMatches,
  taskParent,
  timeline,
  toggleOpen,
  typedDay,
  type GanttBasis,
  type GanttZoom,
  type Span,
} from "@/lib/projects/gantt";
import { projectWhereFor } from "@/lib/projects/service";
import { getSetting } from "@/lib/settings";
import { viewerTimeZone } from "@/lib/time";
import { DateTime } from "luxon";

// Phase 145: the reference's Project Gantt Chart, opened from the project list. Every project
// of the view is a row that opens to its milestones, and each milestone to its tasks (tasks
// outside a milestone sit under the project). Bars run from start to end on scheduled time,
// actual time or both, by day, week or month.
// Phase 392: each is dark enough for the white percentage on it.
const COLORS = { project: "#4d7c0f", milestone: "#c2410c", task: "#0369a1" } as const;
type Kind = keyof typeof COLORS;
const W = { title: 260, start: 120, duration: 84 };
/** The title column (W.title); on a phone narrower, and the only one that stays while the chart scrolls. */
const TITLE_WIDTH = "min-w-[260px] max-w-[260px] max-sm:min-w-[150px] max-sm:max-w-[150px]";
const many = (v: unknown) => (Array.isArray(v) ? v : typeof v === "string" ? [v] : []).filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 40);
const fmt = (d: Date | null) => (d ? `${dayLabel(isoDay(d)).replace(/, (\d\d)$/, "")} ${d.getUTCFullYear()}` : "—");

type Drawn = { span: Span; zone: string | undefined };
type Row = {
  id: string;
  kind: Kind;
  level: number;
  ref: string;
  title: string;
  href: string;
  scheduled: Span;
  actual: Span;
  percent: number | null;
  status: { name: string; color: string | null } | null;
  priority: { name: string; color: string | null } | null;
  owner: string | null;
  open: boolean | null;
  menu: { label: string; href: string }[];
};

export default async function ProjectGanttPage({ searchParams }: PageProps<"/projects/gantt">) {
  const user = await requireUser();
  if (!projectWhereFor(user, "view")) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in GANTT_VIEWS ? sp.view : "all") as GanttView;
  const chosenProjects = many(sp.project);
  const chosenMilestones = many(sp.milestone);
  const tasks = taskFilter(sp.tasks);
  const basis = ganttBasis(sp.basis);
  const zoom = ganttZoom(sp.zoom);
  const from = typedDay(sp.from);
  const to = typedDay(sp.to);
  const exclude = sp.workdays === "1";
  const openAll = sp.open === "*";
  const open = openAll ? [] : many(typeof sp.open === "string" ? sp.open.split(",") : []);

  const [{ projects, total, more, choices }, settings, holidays] = await Promise.all([
    ganttProjects(user, { view, projectIds: chosenProjects }),
    getSetting("operations"),
    exclude ? db.holidayGroup.findFirst({ where: { isDefault: true }, select: { holidays: { select: { date: true, recurring: true } } } }) : null,
  ]);
  const zone = viewerTimeZone();
  const today = DateTime.now().setZone(zone).toISODate()!;
  const prefix = settings.projectPrefix;

  // The address with some settings changed; the chart's state lives in it.
  const state: Record<string, string | string[]> = {
    ...(view !== "all" ? { view } : {}),
    ...(chosenProjects.length ? { project: chosenProjects } : {}),
    ...(chosenMilestones.length ? { milestone: chosenMilestones } : {}),
    ...(tasks !== "all" ? { tasks } : {}),
    ...(basis !== "scheduled" ? { basis } : {}),
    ...(zoom !== "days" ? { zoom } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(exclude ? { workdays: "1" } : {}),
  };
  const href = (openList: string[] | "*") => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(state)) for (const x of Array.isArray(v) ? v : [v]) q.append(k, x);
    const o = openList === "*" ? "*" : openList.join(",");
    if (o) q.set("open", o);
    const s = q.toString();
    return s ? `/projects/gantt?${s}` : "/projects/gantt";
  };
  const isOpen = (id: string) => openAll || open.includes(id);
  const toggle = (id: string) => (openAll ? href(allIds.filter((x) => x !== id)) : href(toggleOpen(open, id)));

  // Every milestone of the projects shown, to choose from.
  const milestoneChoices = projects.flatMap((p) => p.milestones.map((m) => ({ id: m.id, label: `${prefix}${p.number} · ${m.title}` })));
  const shown = chosenMilestones.length ? projects.filter((p) => p.milestones.some((m) => chosenMilestones.includes(m.id))) : projects;
  const allIds = shown.flatMap((p) => [p.id, ...p.milestones.map((m) => m.id)]);

  const rows: Row[] = [];
  for (const p of shown) rows.push(...projectRows(p));
  function projectRows(p: GanttProject): Row[] {
    const ref = `${prefix}${p.number}`;
    const milestones = chosenMilestones.length ? p.milestones.filter((m) => chosenMilestones.includes(m.id)) : p.milestones;
    const visibleTasks = p.tasks.filter((t) => taskMatches(tasks, t, today));
    // A task hangs under its milestone when that milestone is shown, else under the project.
    const shownMilestones = new Set(milestones.map((m) => m.id));
    const loose = chosenMilestones.length ? [] : visibleTasks.filter((t) => taskParent(t, shownMilestones) === null);
    const out: Row[] = [
      {
        id: p.id,
        kind: "project",
        level: 0,
        ref,
        title: p.title,
        href: `/projects/${p.id}`,
        scheduled: { start: p.startDate, end: p.endDate },
        actual: { start: p.actualStart, end: p.actualEnd },
        percent: p.percent,
        status: p.status,
        priority: p.priority,
        owner: p.owner?.name ?? null,
        open: milestones.length || loose.length ? isOpen(p.id) : null,
        menu: [
          ...(p.access.milestones.add ? [{ label: "Add milestone", href: `/projects/${p.id}/milestones/new` }] : []),
          ...(p.access.tasks.add ? [{ label: "Add task", href: `/projects/${p.id}?tab=tasks#add-task` }] : []),
          ...(p.access.projects.edit ? [{ label: "Edit project", href: `/projects/${p.id}/edit` }] : []),
        ],
      },
    ];
    if (!isOpen(p.id)) return out;
    const taskRow = (t: GanttProject["tasks"][number], level: number): Row => ({
      id: t.id,
      kind: "task",
      level,
      ref: "Task",
      title: t.title,
      href: `/tasks/project/${t.id}`,
      scheduled: { start: t.startDate, end: t.dueDate },
      actual: { start: t.actualStart, end: t.actualEnd },
      percent: t.percent,
      status: { name: t.status === "IN_PROGRESS" ? "In progress" : t.status === "ON_HOLD" ? "On hold" : t.status.charAt(0) + t.status.slice(1).toLowerCase(), color: null },
      priority: t.priority,
      owner: t.owner?.name ?? null,
      open: null,
      menu: p.access.tasks.edit ? [{ label: "Edit task", href: `/tasks/project/${t.id}?edit=1` }] : [],
    });
    for (const m of milestones) {
      const own = visibleTasks.filter((t) => t.milestoneId === m.id);
      out.push({
        id: m.id,
        kind: "milestone",
        level: 1,
        ref: "Milestone",
        title: m.title,
        href: `/projects/${p.id}/milestones/${m.id}`,
        scheduled: { start: m.startDate, end: m.dueDate },
        actual: { start: m.actualStart, end: m.actualEnd },
        percent: m.percent,
        status: m.status,
        priority: m.priority,
        owner: m.owner?.name ?? null,
        open: own.length ? isOpen(m.id) : null,
        menu: [
          ...(p.access.tasks.add ? [{ label: "Add task", href: `/projects/${p.id}?tab=tasks#add-task` }] : []),
          ...(p.access.milestones.edit ? [{ label: "Edit milestone", href: `/projects/${p.id}/milestones/${m.id}/edit` }] : []),
        ],
      });
      if (isOpen(m.id)) out.push(...own.map((t) => taskRow(t, 2)));
    }
    out.push(...loose.map((t) => taskRow(t, 1)));
    return out;
  }

  // The spans a row draws; actual dates are moments, read in the viewer's zone.
  const spansOf = (r: Row): Drawn[] => [
    ...(basis !== "actual" ? [{ span: r.scheduled, zone: undefined }] : []),
    ...(basis !== "scheduled" ? [{ span: r.actual, zone }] : []),
  ];
  const line = timeline({
    spans: rows.flatMap((r) => spansOf(r).map((x) => spanDays(x.span, x.zone)).filter((s): s is { from: string; to: string } => Boolean(s))),
    today,
    from,
    to,
    zoom,
    exclude: exclude ? ((test) => (iso: string) => isWeekend(iso) || test(iso))(holidayTest(holidays?.holidays ?? [])) : null,
  });
  const px = DAY_PX[zoom];
  const width = Math.max(line.days.length * px, 200);
  const todayCol = line.days.indexOf(today);
  const headers = headerCells(line.days, zoom);
  // Weekends shaded and day lines drawn behind the bars, when every day is drawn.
  const firstSaturday = line.days.findIndex((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 6);
  const backdrop: CSSProperties | undefined =
    zoom === "days"
      ? {
          backgroundImage: [
            `repeating-linear-gradient(90deg, transparent 0 ${px - 1}px, rgb(148 163 184 / 0.25) ${px - 1}px ${px}px)`,
            ...(!exclude && firstSaturday >= 0 ? [`repeating-linear-gradient(90deg, transparent 0 ${5 * px}px, rgb(148 163 184 / 0.16) ${5 * px}px ${7 * px}px)`] : []),
          ].join(", "),
          backgroundPosition: `0 0${!exclude && firstSaturday >= 0 ? `, ${(firstSaturday - 5) * px}px 0` : ""}`,
        }
      : undefined;

  const popover = "absolute left-0 top-full z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg";
  const toolButton = "inline-flex h-[2rem] cursor-pointer list-none items-center gap-1 rounded border border-sd-input bg-white px-2.5 text-[0.8667rem] text-sd-text hover:bg-slate-50";
  return (
    <div className="space-y-3">
      <PageHeader
        back={{ href: "/projects", label: "Projects" }}
        title="Project Gantt chart"
        description="Projects, their milestones and their tasks over time."
        actions={
          <Link href="/projects" title="Close" className="inline-flex h-[2rem] w-[2rem] items-center justify-center rounded text-sd-muted hover:bg-slate-100">
            <X className="h-4 w-4" aria-hidden />
            <span className="sr-only">Close the Gantt chart</span>
          </Link>
        }
      />

      <form action="/projects/gantt" aria-label="Gantt chart settings" className="flex flex-wrap items-center gap-2">
        {/* The rows stay open across a change of settings. */}
        {openAll || open.length ? <input type="hidden" name="open" value={openAll ? "*" : open.join(",")} /> : null}
        <label className="sr-only" htmlFor="gantt-view">
          Projects shown
        </label>
        <div className="w-40">
          <Select id="gantt-view" name="view" defaultValue={view} options={(Object.keys(GANTT_VIEWS) as GanttView[]).map((v) => ({ value: v, label: GANTT_VIEWS[v] }))} />
        </div>
        <details name="gantt-tools" className="relative">
          <summary className={toolButton}>
            Select projects{chosenProjects.length ? ` (${chosenProjects.length})` : ""}
            <ChevronDown className="h-3 w-3" aria-hidden />
          </summary>
          <fieldset className={popover}>
            <legend className="sr-only">Select projects</legend>
            <p className="text-xs text-sd-label">None ticked: every project of the view.</p>
            {choices.length >= 500 ? <p className="text-xs text-sd-label">The newest 500 projects are listed; switch the view to find others.</p> : null}
            <div className="max-h-56 space-y-1 overflow-y-auto">
              {choices.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-[0.8667rem]">
                  <input type="checkbox" name="project" value={c.id} defaultChecked={chosenProjects.includes(c.id)} className="h-4 w-4 accent-indigo-600" />
                  {prefix}
                  {c.number} {c.title}
                </label>
              ))}
            </div>
          </fieldset>
        </details>
        <details name="gantt-tools" className="relative">
          <summary className={toolButton}>
            Select milestones{chosenMilestones.length ? ` (${chosenMilestones.length})` : ""}
            <ChevronDown className="h-3 w-3" aria-hidden />
          </summary>
          <fieldset className={popover}>
            <legend className="sr-only">Select milestones</legend>
            <p className="text-xs text-sd-label">None ticked: every milestone.</p>
            <div className="max-h-56 space-y-1 overflow-y-auto">
              {milestoneChoices.length ? null : <p className="text-[0.8667rem] text-sd-muted">No milestones in these projects.</p>}
              {milestoneChoices.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-[0.8667rem]">
                  <input type="checkbox" name="milestone" value={c.id} defaultChecked={chosenMilestones.includes(c.id)} className="h-4 w-4 accent-indigo-600" />
                  {c.label}
                </label>
              ))}
            </div>
          </fieldset>
        </details>
        <label className="sr-only" htmlFor="gantt-tasks">
          Tasks shown
        </label>
        <div className="w-40">
          <Select id="gantt-tasks" name="tasks" defaultValue={tasks} options={Object.entries(TASK_FILTERS).map(([value, label]) => ({ value, label }))} />
        </div>
        <details name="gantt-tools" className="relative ml-auto">
          <summary className={toolButton}>
            {basis === "both" ? "Scheduled & actual time" : GANTT_BASES[basis]} · {from || to ? `${from ?? "…"} – ${to ?? "…"}` : "Default date range"} · {GANTT_ZOOMS[zoom]}
            <ChevronDown className="h-3 w-3" aria-hidden />
          </summary>
          <div className={cx(popover, "right-0 left-auto w-80")}>
            <h2 className="text-sm font-semibold">Time settings</h2>
            <fieldset className="space-y-1">
              <legend className="mb-1 text-xs text-sd-label">Gantt chart based on</legend>
              <div className="flex flex-wrap gap-3">
                {(Object.keys(GANTT_BASES) as GanttBasis[]).map((b) => (
                  <label key={b} className="flex items-center gap-1.5 text-[0.8667rem]">
                    <input type="radio" name="basis" value={b} defaultChecked={basis === b} className="accent-indigo-600" />
                    {GANTT_BASES[b]}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1 text-xs text-sd-label">Date range</legend>
              <div className="flex items-center gap-2">
                <Input type="date" name="from" defaultValue={from ?? ""} aria-label="From" />
                <span aria-hidden>–</span>
                <Input type="date" name="to" defaultValue={to ?? ""} aria-label="To" />
              </div>
            </fieldset>
            <label className="block text-[0.8667rem]">
              <span className="mb-1 block text-xs text-sd-label">Zooming</span>
              <Select name="zoom" defaultValue={zoom} options={(Object.keys(GANTT_ZOOMS) as GanttZoom[]).map((z) => ({ value: z, label: GANTT_ZOOMS[z] }))} />
            </label>
            <label className="flex items-center gap-2 text-[0.8667rem]">
              <input type="checkbox" name="workdays" value="1" defaultChecked={exclude} className="h-4 w-4 accent-indigo-600" />
              Exclude holidays and weekends
            </label>
          </div>
        </details>
        <Button type="submit" variant="secondary">
          Apply
        </Button>
      </form>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.8rem] text-sd-muted">
        <Link href={href("*")} className="text-indigo-700 hover:underline">
          Expand all
        </Link>
        <Link href={href([])} className="text-indigo-700 hover:underline">
          Collapse all
        </Link>
        {(["project", "milestone", "task"] as Kind[]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-4 rounded-full" style={{ backgroundColor: COLORS[k] }} aria-hidden />
            {k.charAt(0).toUpperCase() + k.slice(1)}
          </span>
        ))}
        {basis === "both" ? <span>Upper bar: scheduled; lower, lighter bar: actual.</span> : null}
        {more ? (
          <span role="status">
            Showing the first {GANTT_PROJECT_CAP} of {total} projects; choose projects to see the others.
          </span>
        ) : null}
        {line.cutBefore || line.cutAfter ? (
          <span role="status">
            The range is longer than this zoom draws; {[line.cutBefore ? `${line.cutBefore} earlier` : "", line.cutAfter ? `${line.cutAfter} later` : ""].filter(Boolean).join(" and ")} days are left out. Zoom out or narrow the dates.
          </span>
        ) : null}
      </div>

      {/* Room below the rows, as in the reference, so the cards of the last rows show in full. */}
      <div data-gantt-scroll className="min-h-[24rem] overflow-x-auto rounded-lg border border-sd-border bg-white">
        {todayCol > 0 ? <ScrollToToday left={Math.max(todayCol * px - 4 * px, 0)} /> : null}
        <table aria-label="Project Gantt chart" className="border-separate border-spacing-0 text-[0.8667rem]">
          <thead>
            <tr className="h-9 text-left text-xs text-sd-label">
              <th scope="col" className={cx(TITLE_WIDTH, "sticky left-0 z-20 border-b border-r border-sd-border bg-slate-50 px-3 font-medium")}>
                Title
              </th>
              <th scope="col" className="sticky z-20 max-sm:static border-b border-r border-sd-border bg-slate-50 px-3 font-medium" style={{ left: W.title, minWidth: W.start }}>
                Start date
              </th>
              <th scope="col" className="sticky z-20 max-sm:static border-b border-r border-sd-border bg-slate-50 px-3 text-right font-medium" style={{ left: W.title + W.start, minWidth: W.duration }}>
                Duration
              </th>
              <th scope="col" className="border-b border-sd-border bg-slate-50 p-0 font-medium">
                <span className="sr-only">Timeline</span>
                <div className="flex" style={{ width }} aria-hidden>
                  {headers.map((h, i) => (
                    <div key={i} className={cx("truncate border-r border-slate-200 px-1 py-2 text-center whitespace-nowrap", h.weekend && "bg-slate-200/50")} style={{ width: h.span * px }} title={h.title ?? h.label}>
                      {h.label}
                    </div>
                  ))}
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? null : (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-sd-muted">
                  No projects to show.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={`${r.kind}-${r.id}`} className="group/row h-10 hover:bg-slate-50" data-kind={r.kind}>
                <th scope="row" className={cx(TITLE_WIDTH, "sticky left-0 z-10 border-b border-r border-slate-200 bg-white px-1 text-left font-normal group-hover/row:bg-slate-50 has-[details[open]]:z-30")}>
                  <div className="flex items-center gap-1" style={{ paddingLeft: r.level * 16 }}>
                    <RowMenu row={r} />
                    {r.open === null ? (
                      <span className="inline-block w-5" aria-hidden />
                    ) : (
                      <Link href={toggle(r.id)} aria-expanded={r.open} aria-label={`${r.open ? "Collapse" : "Expand"} ${r.title}`} className="inline-flex h-5 w-5 items-center justify-center rounded text-sd-muted hover:bg-slate-200">
                        {r.open ? <ChevronDown className="h-3.5 w-3.5" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden />}
                      </Link>
                    )}
                    <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: COLORS[r.kind] }} aria-hidden />
                    <Link href={r.href} className={cx("truncate hover:underline", r.kind === "project" ? "font-medium text-sd-text" : "text-sd-text")} title={r.title}>
                      {r.kind === "project" ? <span className="sr-only">{r.ref} </span> : null}
                      {r.title}
                    </Link>
                  </div>
                </th>
                <td className="sticky z-10 max-sm:static border-b border-r border-slate-200 bg-white px-3 whitespace-nowrap group-hover/row:bg-slate-50" style={{ left: W.title, minWidth: W.start }}>
                  {fmt(basis === "actual" ? r.actual.start : (r.scheduled.start ?? (basis === "both" ? r.actual.start : null)))}
                </td>
                <td className="sticky z-10 max-sm:static border-b border-r border-slate-200 bg-white px-3 text-right tabular-nums group-hover/row:bg-slate-50" style={{ left: W.title + W.start, minWidth: W.duration }}>
                  {durationDays(...spansOf(r).map((x) => x.span))}
                </td>
                <td className="border-b border-slate-200 p-0">
                  <div className="relative h-10" style={{ width, ...backdrop }}>
                    {todayCol >= 0 ? <div className="absolute inset-y-0 w-px bg-red-500/70" style={{ left: todayCol * px + px / 2 }} aria-hidden /> : null}
                    <Bars row={r} spans={spansOf(r)} days={line.days} px={px} both={basis === "both"} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The row's gear menu, as in the reference: add under it, or edit it. */
function RowMenu({ row }: { row: Row }) {
  if (!row.menu.length) return <span className="inline-block w-6" aria-hidden />;
  return (
    <details name="gantt-row-menu" className="relative">
      <summary className="inline-flex h-6 w-6 cursor-pointer list-none items-center justify-center rounded text-sd-muted hover:bg-slate-200">
        <Settings className="h-3.5 w-3.5" aria-hidden />
        <span className="sr-only">Actions for {row.title}</span>
      </summary>
      <div className="absolute left-0 top-full z-40 mt-1 w-44 rounded-md border border-sd-border bg-white py-1 shadow-lg">
        {row.menu.map((m) => (
          <Link key={m.label} href={m.href} className={menuItem}>
            {m.label}
          </Link>
        ))}
      </div>
    </details>
  );
}

/** The row's bar (two on "both": scheduled above, actual below and lighter) and its hover card. */
function Bars({ row, spans, days, px, both }: { row: Row; spans: Drawn[]; days: string[]; px: number; both: boolean }) {
  const color = COLORS[row.kind];
  const placed = spans.map(({ span: s, zone }, i) => {
    const d = spanDays(s, zone);
    const cols = d ? barColumns(days, d) : null;
    return { i, d, cols, partial: !s.start || !s.end };
  });
  const first = placed.find((p) => p.cols);
  const unscheduled = placed.some((p) => p.partial);
  const labelAt = first?.cols ? (first.cols.end + 1) * px + 6 : 6;
  const card = (
    <span className="pointer-events-none absolute left-0 top-full z-30 mt-1 hidden w-72 rounded-md border border-sd-border bg-white p-3 text-left text-[0.8rem] text-sd-text shadow-lg group-hover/bar:block group-focus-within/bar:block">
      <span className="block text-xs text-sd-muted">{row.ref}</span>
      <span className="block font-semibold">{row.title}</span>
      <span className="mt-0.5 block text-xs text-sd-muted">
        {row.status ? `Status: ${row.status.name}` : null}
        {row.priority ? ` · Priority: ${row.priority.name}` : null}
      </span>
      <span className="mt-2 grid grid-cols-[5rem_1fr] gap-y-0.5 text-xs">
        <span className="text-sd-muted">Scheduled</span>
        <span>
          {fmt(row.scheduled.start)} to {fmt(row.scheduled.end)}
        </span>
        <span className="text-sd-muted">Actual</span>
        <span>
          {fmt(row.actual.start)} to {fmt(row.actual.end)}
        </span>
        <span className="text-sd-muted">Owned by</span>
        <span>{row.owner ?? "—"}</span>
        {row.percent !== null ? (
          <>
            <span className="text-sd-muted">Done</span>
            <span>{row.percent}%</span>
          </>
        ) : null}
      </span>
    </span>
  );
  const bars: ReactNode[] = placed
    .filter((p) => p.cols && p.d)
    .map((p) => {
      const actual = both ? p.i === 1 : false;
      const top = both ? (actual ? 22 : 9) : 13;
      const height = both ? 9 : 14;
      const left = p.cols!.start * px;
      const w = (p.cols!.end - p.cols!.start + 1) * px;
      const label = `${row.ref} ${row.title}, ${both ? (actual ? "actual " : "scheduled ") : ""}${dayLabel(p.d!.from)} to ${dayLabel(p.d!.to)}`;
      return (
        <Link
          key={p.i}
          href={row.href}
          aria-label={label}
          data-bar={both ? (actual ? "actual" : "scheduled") : "bar"}
          className="absolute flex items-center overflow-hidden rounded-full px-1.5 text-[0.65rem] leading-none font-semibold text-white focus:outline-2 focus:outline-offset-1 focus:outline-indigo-500"
          style={{ left: left + 2, width: Math.max(w - 4, 6), top, height, backgroundColor: color, opacity: actual ? 0.5 : 1 }}
        >
          {!actual && row.percent !== null && row.kind !== "task" && w >= 40 && height >= 12 ? `${row.percent}%` : null}
        </Link>
      );
    });
  return (
    <span className="group/bar">
      {bars}
      {unscheduled ? (
        <span className="absolute top-3 text-[0.75rem] whitespace-nowrap text-sd-muted" style={{ left: labelAt }}>
          Not scheduled
        </span>
      ) : null}
      {first?.cols ? <span className="absolute inset-y-0" style={{ left: first.cols.start * px }}>{card}</span> : null}
    </span>
  );
}
