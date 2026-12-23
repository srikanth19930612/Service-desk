// Phase 182: a project's Tasks tab, as the reference has it: its views (All tasks, My tasks, My
// pending tasks, My completed tasks, and one milestone's), the Template view's cards (each opening
// to its form, as before) and the List view with each person's columns, Quick add, Close, Pick
// up, Assign owner, Assign milestone and Delete on the selected tasks, Table settings, paging,
// and the task board as the third layout.
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronDown, LayoutList, List, Columns3, Timer } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { Paging } from "@/components/screens";
import { BulkForm } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { TableSettings } from "@/components/table-settings";
import { Badge, cx, Input, listToolButton, Table, Td } from "@/components/ui";
import { dayText } from "@/lib/history-values";
import { TASK_STATUS_LABEL } from "@/lib/activities";
import { db } from "@/lib/db";
import type { ListColumn } from "@/lib/list-columns";
import type { ListDensity } from "@/lib/list-density";
import { fieldColumnKey, fieldColumns, fieldOf, fieldSorts, fieldText, sortItemsByField, type ListFieldDef } from "@/lib/list-fields";
import { pageSizeOf, sortDirOf } from "@/lib/list-table";
import { BOARD_VIEWS, boardView, inView, sortTasks, type BoardTask } from "@/lib/projects/board";
import type { ProjectAccess } from "@/lib/projects/service";
import { NOBODY, TASK_SORT_COLUMNS, taskLayout, taskListSort, taskPage, type TaskLayout } from "@/lib/projects/task-list";
import { dayIsOver } from "@/lib/tasks/progress";
import { formatDateTime } from "@/lib/time";
import { workingOf, workingText } from "@/lib/requests/worklog-timer";
import { projectTaskTimers } from "@/lib/projects/task-timers";
import { taskAction } from "../actions";
import { bulkTaskAction } from "../task-actions";

const FORM = "task-bulk";
const day = dayText;
const pill = (on: boolean) => cx("rounded-full px-3 py-1 text-[0.8125rem]", on ? "bg-indigo-50 font-medium text-indigo-700" : "text-sd-text hover:bg-slate-100");
const layoutLink = (on: boolean) => cx("flex items-center gap-1 px-2", on ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50");
const menuSelect = "mt-1 block h-[1.7333rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";

export type TaskRow = BoardTask & {
  milestone: { title: string; ownerId: string | null } | null;
  priority: { sortOrder: number; name: string; color: string | null } | null;
  group: { name: string } | null;
  taskType: { name: string } | null;
  /** Phase 187: the task template it was added from. */
  template: { name: string } | null;
  createdById: string | null;
  /** Phase 217: the task module's additional fields. */
  customFields: unknown;
};

type Props<T extends TaskRow> = {
  projectId: string;
  /** Already narrowed to what the person sees, in the tab's own order (scheduled start, then task order). */
  tasks: T[];
  /** The milestones the person sees, in the project's order. */
  milestones: { value: string; label: string }[];
  access: ProjectAccess;
  userId: string;
  members: { value: string; label: string }[];
  params: Record<string, string | string[] | undefined>;
  /** The List view's columns, as this person chose them. */
  columns: ListColumn[];
  /** Phase 193: how often this person has the tab reload itself, in minutes (0: never). */
  refresh: number;
  /** Phase 214: this person's row spacing for the tab. */
  density: ListDensity;
  /** Phase 217: the task module's active additional fields (columns and sorts of the List view). */
  fields: ListFieldDef[];
  money: (amount: number) => string;
  /** Now, and the viewer's zone: a task not done is overdue once the day of its scheduled end is over there (Phase 411). */
  now: Date;
  zone: string;
  /** A task's form inside its card (the Template view), for people who may change it. */
  editor: (t: T) => ReactNode;
  /** The task board, shown in the Board layout. */
  board: ReactNode;
};

export async function TasksTab<T extends TaskRow>({ projectId, tasks, milestones, access, userId, members, params, columns, refresh, density, fields, money, now, zone, editor, board }: Props<T>) {
  const layout: TaskLayout = taskLayout(params.layout);
  const view = boardView(params.view, milestones.map((m) => m.value));
  const sort = taskListSort(params.sort);
  // Phase 217: or one of the task's additional fields, while it is active.
  const fieldSort = typeof params.sort === "string" ? fieldOf(fields, params.sort) : undefined;
  const sortKey = fieldSort ? fieldColumnKey(fieldSort.key) : sort;
  const dir = sortDirOf(params.dir) ?? "asc";
  const size = pageSizeOf(params.size, 25);
  // What every link keeps: the view and the sort follow the person between layouts.
  const keep: Record<string, string> = { tab: "tasks", ...(view !== "all" ? { view } : {}), ...(layout !== "cards" ? { layout } : {}), ...(sortKey ? { sort: sortKey, dir } : {}), ...(size !== 25 ? { size: String(size) } : {}) };
  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(keep);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    return `/projects/${projectId}?${p}`;
  };

  const nav = (
    <nav aria-label="Task layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white text-[0.8125rem]">
      {(
        [
          ["cards", "Template view", LayoutList],
          ["table", "List view", List],
          ["board", "Board", Columns3],
        ] as const
      ).map(([key, label, Icon]) => (
        <Link key={key} href={href({ layout: key === "cards" ? null : key, page: null })} aria-current={layout === key ? "page" : undefined} className={layoutLink(layout === key)}>
          <Icon className="h-4 w-4" aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  );
  if (layout === "board") {
    return (
      <div className="space-y-3">
        <div className="flex justify-end">{nav}</div>
        {board}
      </div>
    );
  }

  const counts = Object.fromEntries(BOARD_VIEWS.map((v) => [v.value, inView(tasks, v.value, userId).length]));
  // Phase 235: who is timing each task, when the Worklog timer column or sort needs it.
  const timed = layout === "table" && (columns.some((c) => c.key === "worklogTimer") || sort === "worklogTimer");
  const timersOf = timed ? await projectTaskTimers(tasks.map((t) => t.id)) : new Map<string, string[]>();
  const inThisView = inView(
    timed ? tasks.map((t) => ({ ...t, timers: timersOf.get(t.id) ?? [] })) : tasks,
    view,
    userId,
  );
  const ordered = fieldSort
    ? sortItemsByField(fieldSort, dir, inThisView, (a, b) => a.sortOrder - b.sortOrder)
    : sort
      ? sortTasks(inThisView, sort, dir === "desc")
      : inThisView;
  const page = taskPage(params.page, ordered.length, size);
  const shown = ordered.slice((page - 1) * size, page * size);
  const milestoneView = view.startsWith("m:") ? view.slice(2) : null;

  const canEdit = access.tasks.edit;
  const canDelete = access.tasks.delete;
  const bulk = canEdit || canDelete;
  const member = members.some((m) => m.value === userId);
  // Someone who sees only their own tasks cannot hand one to someone else.
  const canAssign = canEdit && access.limit !== "tasks";
  const checkbox = (t: T, className?: string) =>
    bulk ? <input type="checkbox" form={FORM} name="ids" value={t.id} aria-label={`Select ${t.title}`} className={cx("h-4 w-4 accent-indigo-600", className)} /> : null;
  const overdue = (t: TaskRow) => Boolean(t.dueDate && dayIsOver(t.dueDate, now, zone) && t.status !== "COMPLETED");
  const statusOf = (t: TaskRow) => TASK_STATUS_LABEL[t.status as keyof typeof TASK_STATUS_LABEL] ?? t.status;

  // "Created by" names, only when that column is shown.
  const creatorIds = columns.some((c) => c.key === "createdBy") ? [...new Set(shown.map((t) => t.createdById).filter((x): x is string => Boolean(x)))] : [];
  const creators = new Map(creatorIds.length ? (await db.user.findMany({ where: { id: { in: creatorIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]) : []);
  const cell = (t: TaskRow, key: string): ReactNode => {
    // Phase 217: an additional field, as the task's page shows it.
    const field = fieldOf(fields, key);
    if (field) return fieldText(field, t.customFields) || "—";
    switch (key) {
      case "status":
        return statusOf(t);
      case "priority":
        return t.priority ? (
          <Badge color={t.priority.color} shape="square">
            {t.priority.name}
          </Badge>
        ) : (
          "—"
        );
      case "owner":
        return t.owner?.name ?? "—";
      case "percent":
        return `${t.percent}%`;
      case "actualEnd":
        return t.actualEnd ? formatDateTime(t.actualEnd) : "—";
      case "actualStart":
        return t.actualStart ? formatDateTime(t.actualStart) : "—";
      case "cost":
        return t.additionalCost == null ? "—" : money(Number(t.additionalCost));
      case "createdBy":
        return (t.createdById && creators.get(t.createdById)) || "—";
      case "created":
        return formatDateTime(t.createdAt);
      case "group":
        return t.group?.name ?? "—";
      case "milestone":
        return t.milestone?.title ?? "—";
      case "scheduledEnd":
        return <span className={overdue(t) ? "text-red-700" : undefined}>{day(t.dueDate)}</span>;
      case "scheduledStart":
        return day(t.startDate);
      case "taskType":
        return t.taskType?.name ?? "—";
      case "template":
        return t.template?.name ?? "—";
      case "worklogTimer": {
        // Phase 235: as the request list's column (Phase 230): a timer, how many, and who in its name.
        const w = workingOf(t.timers ?? [], userId);
        if (!w.count) return "—";
        const text = workingText(w.mine, w.others, "task");
        return (
          <span role="img" aria-label={text} title={text} className="inline-flex items-center gap-1 text-green-700">
            <Timer className="h-4 w-4" aria-hidden />
            <span className="text-xs font-medium">{w.count}</span>
          </span>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <nav aria-label="Task views" className="flex flex-wrap gap-1">
            {BOARD_VIEWS.map((v) => (
              <Link key={v.value} href={href({ view: v.value === "all" ? null : v.value, page: null })} aria-current={v.value === view ? "page" : undefined} className={pill(v.value === view)}>
                {v.label} <span className="tabular-nums text-sd-muted">{counts[v.value]}</span>
              </Link>
            ))}
          </nav>
          {milestones.length ? (
            // One milestone's tasks: the reference lists its milestones under the views.
            <form method="get" action={`/projects/${projectId}`} className="flex min-w-0 max-w-full items-center gap-1 text-[0.8125rem]">
              {Object.entries(keep)
                .filter(([k]) => k !== "view")
                .map(([k, v]) => (
                  <input key={k} type="hidden" name={k} value={v} />
                ))}
              <label htmlFor="task-milestone-view" className="shrink-0 text-sd-muted">
                Tasks of
              </label>
              <select id="task-milestone-view" name="view" defaultValue={milestoneView ? view : ""} className="h-[1.7333rem] min-w-0 rounded border border-sd-input bg-white px-2">
                <option value="">— a milestone —</option>
                {milestones.map((m) => (
                  <option key={m.value} value={`m:${m.value}`}>
                    {m.label}
                  </option>
                ))}
              </select>
              <button className={listToolButton}>Show</button>
            </form>
          ) : null}
        </div>
        {nav}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {access.tasks.add ? (
          // Quick add: a title only. Someone who sees only their own tasks or milestones owns what they
          // add, and a milestone's view adds to that milestone.
          <ActionForm action={taskAction.bind(null, projectId, null)} submitLabel="Add" className="flex items-center gap-2">
            {access.limit ? <input type="hidden" name="ownerId" value={userId} /> : null}
            {milestoneView ? <input type="hidden" name="milestoneId" value={milestoneView} /> : null}
            <Input name="title" placeholder="Quick add: task title" aria-label="Quick add a task" className="h-[1.7333rem] w-56" />
          </ActionForm>
        ) : null}
        {canEdit ? (
          <button type="submit" form={FORM} name="op" value="close" aria-label="Close selected tasks" className={listToolButton}>
            Close
          </button>
        ) : null}
        {canEdit && member ? (
          <button type="submit" form={FORM} name="op" value="pickup" aria-label="Pick up selected tasks" className={listToolButton}>
            Pick up
          </button>
        ) : null}
        {canAssign ? (
          <details className="relative">
            <summary className={cx(listToolButton, "cursor-pointer list-none")}>
              Assign owner
              <ChevronDown className="h-3 w-3" aria-hidden />
            </summary>
            <div className="absolute left-0 top-full z-30 mt-1 w-64 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg">
              <label htmlFor="task-new-owner" className="block text-[0.8rem] text-sd-muted">
                New owner
              </label>
              <select id="task-new-owner" form={FORM} name="newOwnerId" defaultValue={NOBODY} className={menuSelect}>
                <option value={NOBODY}>Nobody</option>
                {members.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <button type="submit" form={FORM} name="op" value="owner" aria-label="Assign the selected tasks" className={listToolButton}>
                Assign
              </button>
            </div>
          </details>
        ) : null}
        {canEdit ? (
          <details className="relative">
            <summary className={cx(listToolButton, "cursor-pointer list-none")}>
              Assign milestone
              <ChevronDown className="h-3 w-3" aria-hidden />
            </summary>
            <div className="absolute left-0 top-full z-30 mt-1 w-64 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg">
              <label htmlFor="task-new-milestone" className="block text-[0.8rem] text-sd-muted">
                Move to milestone
              </label>
              <select id="task-new-milestone" form={FORM} name="newMilestoneId" defaultValue={milestones[0]?.value ?? NOBODY} className={menuSelect}>
                {access.limit !== "milestones" ? <option value={NOBODY}>No milestone</option> : null}
                {milestones.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <button type="submit" form={FORM} name="op" value="milestone" aria-label="Move the selected tasks" className={listToolButton}>
                Move
              </button>
            </div>
          </details>
        ) : null}
        {canDelete ? (
          <button type="submit" form={FORM} name="op" value="delete" aria-label="Delete selected tasks" className={listToolButton}>
            Delete
          </button>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          {layout === "table" ? <ListColumnsMenu list="projectTasks" shown={columns} extra={fieldColumns(fields)} /> : null}
          <TableSettings
            action={`/projects/${projectId}`}
            sorts={{ ...TASK_SORT_COLUMNS, ...fieldSorts(fields) }}
            sort={sortKey}
            dir={dir}
            size={size}
            keep={{ tab: "tasks", view: view !== "all" ? view : "", layout: layout !== "cards" ? layout : "" }}
            defaultOrder="Scheduled start, then task order"
            refresh={{ list: "projectTasks", minutes: refresh }}
            density={density}
          />
          <Paging total={ordered.length} page={page} size={size} hrefFor={(n) => href({ page: String(n) })} />
        </div>
      </div>

      {bulk ? <BulkForm id={FORM} action={bulkTaskAction.bind(null, projectId)} confirm={{ delete: "Delete the selected tasks with their comments and files? Time logged on them stays on the project." }} /> : null}

      {layout === "table" ? (
        <Table flush compact={density === "compact"} head={[bulk ? <SelectAll key="s" name="ids" form={FORM} label="Select all tasks" /> : "", "Title", ...columns.map((c) => c.label)]} empty={access.limit ? "No tasks of yours here." : "No tasks here."}>
          {shown.map((t) => (
            <tr key={t.id}>
              <Td className="w-[1%]">{checkbox(t)}</Td>
              <Td className="min-w-[12rem]">
                <Link href={`/tasks/project/${t.id}`} className="font-semibold text-sd-title hover:text-indigo-700">
                  {t.title}
                </Link>
              </Td>
              {/* One line each; the table scrolls sideways when the chosen columns are wider than the tab. */}
              {columns.map((c) => (
                <Td key={c.key} className="whitespace-nowrap">
                  {cell(t, c.key)}
                </Td>
              ))}
            </tr>
          ))}
        </Table>
      ) : (
        <div className="space-y-2">
          {bulk && shown.length ? (
            <label className="flex items-center gap-2 text-[0.8125rem] text-sd-muted">
              <SelectAll name="ids" form={FORM} label="Select all tasks" />
              Select all
            </label>
          ) : null}
          {shown.map((t) => (
            <div key={t.id} className="flex items-start gap-2">
              {checkbox(t, "mt-4 shrink-0")}
              {/* The card: its title, status, priority, owner and scheduled end, its milestone and progress; it opens to the task's form. */}
              <details className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white p-3">
                <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <Link href={`/tasks/project/${t.id}`} className="font-medium text-indigo-700 hover:underline">
                    {t.title}
                  </Link>
                  <span className="text-xs text-slate-500">
                    Status: {statusOf(t)} · Priority: {t.priority?.name ?? "Not assigned"} · Owner: {t.owner?.name ?? "Not assigned"} · Scheduled end:{" "}
                    <span className={overdue(t) ? "text-red-700" : undefined}>{day(t.dueDate)}</span>
                  </span>
                  <span className="ml-auto flex items-center gap-3 text-xs">
                    <span className="text-slate-500">{t.milestone ? t.milestone.title : "No milestone"}</span>
                    <span className="tabular-nums font-medium text-slate-700">{t.percent}%</span>
                  </span>
                </summary>
                {editor(t)}
              </details>
            </div>
          ))}
          {!shown.length ? <p className="text-sm text-slate-500">{access.limit ? "No tasks of yours here." : tasks.length ? "No tasks in this view." : "No tasks yet."}</p> : null}
        </div>
      )}
    </div>
  );
}
