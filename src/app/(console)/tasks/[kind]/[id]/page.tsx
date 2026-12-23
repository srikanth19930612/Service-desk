// A task's own page, as in the reference: Details, Task dependency, Worklogs, Comments and
// History, with Close, Pick up and Delete. Tasks are still edited on the Tasks tab of the
// record they belong to. A project task keeps its own files in the side panel (Phase 181).
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CommentThread } from "@/components/comment-thread";
import { RecordAttachments } from "@/components/record-attachments";
import { ActionGroup, ActionsMenu, BackButton, groupItem, MenuItem, MetaField, ModuleIcon, PropertiesPanel, PropRow, RecordScreen } from "@/components/screens";
import { Badge, Card, Field, Input, Select, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import { LIVE_MILESTONE } from "@/lib/projects/trash";
import { ProjectTaskFields } from "@/components/project-task-fields";
import { FormAttachments } from "@/components/form-attachments";
import { recordAttachments } from "@/lib/record-attachments";
import { ownerOptions } from "@/lib/projects/member-list";
import { TaskLayoutFields, type TaskLayoutValues } from "@/components/task-layout-fields";
import { defaultTaskLayout, taskLayoutFor } from "@/lib/tasks/layout-store";
import { recordFieldDefs } from "@/lib/record-fields";
import { loadRequestOptions } from "@/lib/requests/options";
import { taskAction as projectTaskAction } from "../../../projects/actions";
import { taskAction as requestTaskAction } from "../../../requests/[number]/actions";
import { updateTaskAction as workTaskAction } from "../../../work-actions";
import { runningTimer, taskLinks, taskRights, taskTime } from "@/lib/tasks/operations";
import { formatDuration } from "@/lib/time";
import { dayText } from "@/lib/history-values";
import { HistoryTab, WorkTaskFields } from "@/components/work-tabs";
import { requireUser } from "@/lib/auth/session";
import { isTaskPageKind, taskCommentsFor, taskContext, taskUrl } from "@/lib/tasks/context";
import { formatDateTime, viewerTimeZone } from "@/lib/time";
import { moneyFormatter } from "@/lib/money";
import { projectAccess, seesMilestone } from "@/lib/projects/service";
import { formatEffort, NOTIFY_BEFORE } from "@/lib/tasks/fields";
import { taskPosition } from "@/lib/tasks/order";
import { taskPageProgress } from "@/lib/tasks/progress";
import { addTaskCommentAction, addTaskLinkAction, closeTaskAction, deleteTaskCommentAction, startTimerAction, stopTimerAction, deleteTaskPageAction, editTaskCommentAction, logTaskTimeAction, pickUpTaskAction, removeTaskLinkAction } from "../../actions";

const TABS = [
  ["details", "Details"],
  ["dependency", "Task dependency"],
  ["worklogs", "Worklogs"],
  ["comments", "Comments"],
  ["history", "History"],
] as const;
const HISTORY = {
  "task.created": "Task added",
  "task.updated": "Updated",
  "task.status": "Status changed",
  "task.closed": "Closed",
  "task.comment_added": "Comment added",
  "task.comment_replied": "Reply added",
  "task.comment_edited": "Comment edited",
  "task.comment_deleted": "Comment deleted",
  "task.time_added": "Time logged",
};
const STATUS = { OPEN: "Open", IN_PROGRESS: "In progress", ON_HOLD: "On hold", COMPLETED: "Completed", CANCELED: "Canceled" } as const;
const MODULE = { request: "request", problem: "problem", change: "change", release: "release", project: "project" } as const;
const when = (d: Date | null | undefined) => (d ? formatDateTime(d) : null);
const onDay = (d: Date | null | undefined) => (d ? dayText(d) : null);

export default async function TaskPage({ params, searchParams }: PageProps<"/tasks/[kind]/[id]">) {
  const user = await requireUser();
  const { kind, id } = await params;
  const sp = await searchParams;
  const tab = String(sp.tab ?? "details");
  if (!isTaskPageKind(kind)) notFound();
  const ctx = await taskContext(user, kind, id);
  if (!ctx) notFound();
  const t = ctx.row;
  const base = taskUrl(kind, id);
  const rights = await taskRights(user, ctx);
  const timer = rights.canEdit ? await runningTimer(kind, id, user.id) : null;
  const closed = t.status === "COMPLETED" || t.status === "CANCELED";
  const start = "scheduledStart" in t ? t.scheduledStart : t.startDate;
  // A project task's scheduled end is its due date.
  const end = "scheduledEnd" in t ? t.scheduledEnd : t.dueDate;
  // Request and work tasks have a Due by (shown "—" when empty); project tasks have none.
  const hasDue = "dueAt" in t;
  const due = "dueAt" in t ? t.dueAt : null;
  const percent = "percentComplete" in t ? t.percentComplete : t.percent;
  const effort = "estimatedMinutes" in t ? t.estimatedMinutes : t.estimatedHours != null ? t.estimatedHours * 60 : null;
  const notify = (m: number | null | undefined) => (m ? (NOTIFY_BEFORE.find((o) => o.value === m)?.label ?? `${m} minutes`) : "Never");
  // Phase 187: the reference's side panel and Task Details.
  const [money, order, extra] = await Promise.all([moneyFormatter(), taskPosition(kind, t), associated(user, kind, ctx)]);
  const progress = taskPageProgress(kind, t, new Date(), viewerTimeZone());
  const template = "template" in t ? (t.template?.name ?? null) : undefined;
  // Phase 410: a project task is scheduled by the day, so it shows no clock time.
  const scheduled = kind === "project" ? onDay : when;
  const details: [string, string | null][] = [
    ["Scheduled start", scheduled(start)],
    ["Scheduled end", scheduled(end)],
    ["Actual start", when(t.actualStart)],
    ["Actual end", when(t.actualEnd)],
    ...(hasDue ? ([["Due by", when(due)]] as [string, string | null][]) : []),
    ["Owner", t.owner?.name ?? null],
    ["Group", t.group?.name ?? null],
    ["Priority", t.priority?.name ?? null],
    ["Status", STATUS[t.status]],
    ["Additional cost", t.additionalCost != null ? money(Number(t.additionalCost)) : null],
    ["Task type", t.taskType?.name ?? null],
    ["Notify before scheduled start", notify(t.notifyBeforeMinutes)],
    ["Notify before scheduled end", notify(t.notifyBeforeEndMinutes)],
    ["% completed", percent !== null && percent !== undefined ? `${percent}%` : null],
    ["Estimated effort", formatEffort(effort) || null],
  ];

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href={ctx.parent.url.replace(/^https?:\/\/[^/]+/, "")} label={`the ${MODULE[ctx.parentKind]}`} />
          {/* Phase 197: the reference's Edit, Close and Delete; Pick up and the timer when they apply. */}
          {rights.canEdit || rights.canDelete ? (
            <ActionGroup>
              {rights.canEdit ? (
                <Link href={`${base}?edit=1`} className={groupItem}>
                  Edit
                </Link>
              ) : null}
              {rights.canEdit && !closed ? <ConfirmButton action={closeTaskAction.bind(null, kind, id)} label="Close" variant="group" confirm="Mark this task completed?" /> : null}
              {rights.canDelete ? (
                <ConfirmButton
                  action={deleteTaskPageAction.bind(null, kind, id)}
                  label="Delete"
                  ariaLabel="Delete task"
                  variant="group"
                  confirm="Delete this task with its comments and files? Time logged on it stays on the record."
                />
              ) : null}
              {rights.canEdit && t.ownerId !== user.id ? <ConfirmButton action={pickUpTaskAction.bind(null, kind, id)} label="Pick up" variant="group" /> : null}
              {/* A timer per person: stopping it logs the time on the task's worklogs. */}
              {!rights.canEdit ? null : timer ? (
                <ConfirmButton action={stopTimerAction.bind(null, kind, id)} label="Stop timer" variant="group" />
              ) : !closed ? (
                <ConfirmButton action={startTimerAction.bind(null, kind, id)} label="Start timer" variant="group" />
              ) : null}
            </ActionGroup>
          ) : null}
        </>
      }
      menu={
        // Phase 197: the reference's Actions on a task: Add worklog and Add comment.
        <ActionsMenu>
          {rights.canEdit ? <MenuItem href={`${base}?tab=worklogs#add-worklog`}>Add worklog</MenuItem> : null}
          <MenuItem href={`${base}?tab=comments#task-comments`}>Add comment</MenuItem>
        </ActionsMenu>
      }
      icon={<ModuleIcon module="task" size="lg" />}
      reference={`${ctx.parent.label.replace(/^\w/, (c) => c.toUpperCase())} » Task`}
      title={t.title}
      badges={timer ? <span className="rounded bg-emerald-50 px-2 py-0.5 text-[0.8rem] text-emerald-800">Your timer started {formatDateTime(timer.startedAt)}</span> : null}
      meta={
        <MetaField label="Belongs to">
          <Link href={ctx.parent.url.replace(/^https?:\/\/[^/]+/, "")} className="text-indigo-700 hover:underline">
            {ctx.parent.label}
          </Link>
        </MetaField>
      }
      tabs={TABS.map(([key, label]) => ({ key, label, href: `${base}?tab=${key}` }))}
      current={tab}
      aside={
        <>
          <PropertiesPanel>
            {/* A task may come from a task template (a problem's, change's or release's since Phase 198). */}
            {template !== undefined ? <PropRow label="Task template">{template}</PropRow> : null}
            <PropRow label="Status">
              <Badge shape="square">{STATUS[t.status]}</Badge>
            </PropRow>
            <PropRow label="Owner">{t.owner?.name}</PropRow>
            <PropRow label="Group">{t.group?.name}</PropRow>
            <PropRow label="Priority">{t.priority?.name}</PropRow>
            <PropRow label="Task type">{t.taskType?.name}</PropRow>
            {hasDue ? <PropRow label="Due by">{when(due)}</PropRow> : null}
            <PropRow label="Progress">
              <span data-testid="task-progress" className={progress.late ? "text-red-700" : undefined}>
                {progress.text}
              </span>
            </PropRow>
            <PropRow label="Task order">{order ? <span title={`${order.position} of ${order.of}${"stage" in t && t.stage ? " in its stage" : ""}`}>{order.position}</span> : null}</PropRow>
            <PropRow label="% completed">{percent !== null && percent !== undefined ? `${percent}%` : null}</PropRow>
            {rights.canEdit ? <PropRow label="Worklog timer">{timer ? `Running since ${formatDateTime(timer.startedAt)}` : "Not running"}</PropRow> : null}
            {extra.map((a) => (
              <PropRow key={a.label} label={a.label}>
                {a.href ? (
                  <Link href={a.href} className="text-indigo-700 hover:underline">
                    {a.text}
                  </Link>
                ) : (
                  a.text
                )}
              </PropRow>
            ))}
          </PropertiesPanel>
          {/* The task's own files (closed tasks take files too): project tasks since Phase 181, the others since Phase 188. */}
          <RecordAttachments kind={kind === "project" ? "task" : kind === "request" ? "requestTask" : "workTask"} recordId={id} canEdit={rights.canEdit} />
        </>
      }
    >
      {tab === "dependency" ? (
        <Dependencies kind={kind} ctx={ctx} canEdit={rights.canEdit} />
      ) : tab === "worklogs" ? (
        <Worklogs kind={kind} id={id} canEdit={rights.canEdit} />
      ) : tab === "comments" ? (
        <TaskComments kind={kind} id={id} readerId={user.id} canModerate={ctx.canModerate} />
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "Task", id }} labels={HISTORY} />
      ) : (
        <div className="space-y-4">
          {sp.edit === "1" && rights.canEdit ? (
            <Card className="p-4" data-task-editor>
              <h2 className="mb-3 text-sm font-semibold">Edit task</h2>
              <TaskEditor kind={kind} ctx={ctx} />
            </Card>
          ) : null}
          <dl className="grid max-w-3xl gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
            {details.map(([label, value]) => (
              <div key={label} className="flex gap-3">
                <dt className="w-32 shrink-0 text-slate-500">{label}</dt>
                <dd>{value ?? "—"}</dd>
              </div>
            ))}
          </dl>
          <section>
            <h2 className="text-sm font-semibold">Description</h2>
            <p className="mt-1 max-w-3xl text-sm whitespace-pre-wrap text-slate-700">{t.description ?? "No description."}</p>
          </section>
          <p className="text-sm text-slate-600">
            The task is also listed on the{" "}
            <Link href={ctx.parent.url.replace(/^https?:\/\/[^/]+/, "")} className="text-indigo-700 hover:underline">
              Tasks tab of the {MODULE[ctx.parentKind]}
            </Link>
            .
          </p>
        </div>
      )}
    </RecordScreen>
  );
}

/**
 * Phase 187: the side panel's Associated rows: the record the task belongs to, and a project
 * task's milestone (a link only for someone whose project role shows them that milestone).
 */
async function associated(user: Awaited<ReturnType<typeof requireUser>>, kind: "request" | "work" | "project", ctx: NonNullable<Awaited<ReturnType<typeof taskContext>>>) {
  const path = (url: string) => url.replace(/^https?:\/\/[^/]+/, "").replace(/\?tab=tasks$/, "");
  if (kind === "project") {
    const t = ctx.row as { projectId: string; milestoneId: string | null; milestone: { title: string; ownerId: string | null } | null };
    const p = await db.project.findUnique({ where: { id: t.projectId }, select: { title: true } });
    const rows: { label: string; text: string; href?: string }[] = [{ label: "Associated project", text: p?.title ?? "—", href: path(ctx.parent.url) }];
    if (t.milestone && t.milestoneId) {
      const access = await projectAccess(user, t.projectId);
      const sees = access ? seesMilestone(access, user.id, { ownerId: t.milestone.ownerId }) : false;
      rows.push({ label: "Associated milestone", text: t.milestone.title, href: sees ? `/projects/${t.projectId}/milestones/${t.milestoneId}` : undefined });
    }
    return rows;
  }
  if (kind === "request") {
    const r = await db.request.findUnique({ where: { id: ctx.parentId }, select: { subject: true } });
    return [{ label: "Associated request", text: r?.subject ?? ctx.parent.label, href: path(ctx.parent.url) }];
  }
  const word = ctx.parentKind === "problem" ? "problem" : ctx.parentKind === "change" ? "change" : "release";
  return [{ label: `Associated ${word}`, text: ctx.parent.label.replace(/^\w+ /, ""), href: path(ctx.parent.url) }];
}

async function TaskComments({ kind, id, readerId, canModerate }: { kind: "request" | "work" | "project"; id: string; readerId: string; canModerate: boolean }) {
  const rows = await taskCommentsFor(kind, id);
  // Task comments are for the desk: nothing is shown to requesters.
  const comments = rows.map((c) => ({ ...c, showToRequester: false, replies: c.replies.map((r) => ({ ...r, showToRequester: false })) }));
  return (
    <CommentThread
      headingId="task-comments"
      comments={comments}
      readerId={readerId}
      tech={false}
      canModerate={canModerate}
      emptyText="No comments yet."
      actions={{
        add: (parentId) => addTaskCommentAction.bind(null, kind, id, parentId),
        edit: (commentId) => editTaskCommentAction.bind(null, commentId),
        remove: (commentId) => deleteTaskCommentAction.bind(null, commentId),
        // Never offered: there is no requester lock on task comments.
        shown: () => async () => ({}),
      }}
    />
  );
}

const STATUS_LABEL = STATUS;

/** The tasks this one waits on (editable) and the tasks that wait on it. */
async function Dependencies({ kind, ctx, canEdit }: { kind: "request" | "work" | "project"; ctx: NonNullable<Awaited<ReturnType<typeof taskContext>>>; canEdit: boolean }) {
  const links = await taskLinks(kind, ctx);
  const linked = new Set(links.waitsOn.map((x) => x.id));
  const options = links.others.filter((o) => !linked.has(o.id)).map((o) => ({ value: o.id, label: o.title }));
  const row = (x: { id: string; title: string; status: keyof typeof STATUS; owner: { name: string } | null }, remove?: boolean) => (
    <tr key={x.id}>
      <Td>
        <Link href={taskUrl(kind, x.id)} className="text-indigo-700 hover:underline">
          {x.title}
        </Link>
      </Td>
      <Td>{STATUS_LABEL[x.status]}</Td>
      <Td>{x.owner?.name ?? "—"}</Td>
      <Td className="text-right">{remove && canEdit ? <ConfirmButton action={removeTaskLinkAction.bind(null, kind, ctx.id, x.id)} label="Remove" variant="ghost" /> : null}</Td>
    </tr>
  );
  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Waits on</h2>
        <Table head={["Task", "Status", "Owner", ""]} empty="It waits on no other task.">
          {links.waitsOn.map((x) => row(x, true))}
        </Table>
        {canEdit && options.length ? (
          <ActionForm action={addTaskLinkAction.bind(null, kind, ctx.id)} submitLabel="Add preceding task" className="flex flex-wrap items-end gap-2">
            <Field label="Preceding task" name="dependsOnId" id="depends-on">
              <Select id="depends-on" name="dependsOnId" options={options} placeholder="— Choose a task —" />
              <FieldError name="dependsOnId" />
            </Field>
          </ActionForm>
        ) : null}
        <p className="text-[0.8rem] text-slate-500">It cannot be closed until every task it waits on is closed or canceled; its owner hears when they are. Starting it early is allowed.</p>
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Dependent tasks</h2>
        <Table head={["Task", "Status", "Owner", ""]} empty="No task waits on this one.">
          {links.dependents.map((x) => row(x))}
        </Table>
      </section>
    </div>
  );
}

/** Time logged on the task (it also counts on the record). */
async function Worklogs({ kind, id, canEdit }: { kind: "request" | "work" | "project"; id: string; canEdit: boolean }) {
  const [time, types] = await Promise.all([taskTime(kind, id), db.worklogType.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } })]);
  return (
    <div className="space-y-4">
      <p className="text-sm">
        Time spent: <span className="font-medium">{formatDuration(time.minutes)}</span> · Charges: labour {time.labour.toFixed(2)}, other {time.other.toFixed(2)}, total {(time.labour + time.other).toFixed(2)}
      </p>
      <Table head={["When", "Who", "Time", "Description"]} empty="No time logged on this task.">
        {time.rows.map((r) => (
          <tr key={r.id}>
            <Td>{formatDateTime(r.at)}</Td>
            <Td>{r.who}</Td>
            <Td>{formatDuration(r.minutes)}</Td>
            <Td className="whitespace-pre-wrap">{r.description ?? ""}</Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <Card id="add-worklog" className="scroll-mt-4 p-4">
          <h3 className="mb-2 text-sm font-semibold">Add worklog</h3>
          <ActionForm action={logTaskTimeAction.bind(null, kind, id)} submitLabel="Add worklog" className="grid max-w-3xl gap-3 sm:grid-cols-4">
            <Field label="Hours" name="hours" id="log-hours">
              <Input id="log-hours" name="hours" type="number" min={0} step="0.25" />
            </Field>
            <Field label="Minutes" name="minutes" id="log-minutes">
              <Input id="log-minutes" name="minutes" type="number" min={0} max={59} />
              <FieldError name="minutes" />
            </Field>
            <Field label="Worklog type" name="typeId" id="log-type">
              <Select id="log-type" name="typeId" options={types.map((x) => ({ value: x.id, label: x.name }))} placeholder="— None —" />
            </Field>
            <Field label="Other charges" name="otherCharges" id="log-other">
              <Input id="log-other" name="otherCharges" inputMode="decimal" />
            </Field>
            <div className="sm:col-span-4">
              <Field label="Description" name="description" id="log-description">
                <Input id="log-description" name="description" />
              </Field>
            </div>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}

/**
 * The task's own form, the one its record's Tasks tab uses, saved by the same action (so the
 * same rights and checks apply). Shown on the Details tab after Edit.
 */
async function TaskEditor({ kind, ctx }: { kind: "request" | "work" | "project"; ctx: NonNullable<Awaited<ReturnType<typeof taskContext>>> }) {
  const t = ctx.row as never;
  const sorted = { orderBy: [{ sortOrder: "asc" as const }, { name: "asc" as const }] };
  const opt = (rows: { id: string; name: string }[]) => rows.map((r) => ({ value: r.id, label: r.name }));
  const [priorities, taskTypes, groups, defs] = await Promise.all([
    db.priority.findMany({ where: { isActive: true }, ...sorted }),
    db.taskType.findMany({ where: { isActive: true }, ...sorted }),
    db.technicianGroup.findMany({ orderBy: { name: "asc" } }),
    recordFieldDefs("TASK"),
  ]);
  const values = ctx.row as { customFields?: unknown };
  // Phase 194: the task's files, each to tick for removal on save.
  const files = await recordAttachments(kind === "request" ? "requestTask" : kind === "work" ? "workTask" : "task", ctx.id);
  if (kind === "request") {
    const options = await loadRequestOptions();
    return (
      <ActionForm action={requestTaskAction.bind(null, ctx.parentId, ctx.id)} submitLabel="Save task" className="grid max-w-3xl gap-3 sm:grid-cols-2">
        <TaskLayoutFields
          layout={await taskLayoutFor(t as { templateId?: string | null })}
          variant="request"
          mode="edit"
          values={{ ...(t as TaskLayoutValues), customFields: values.customFields }}
          idPrefix="edit-"
          technicians={options.technician}
          priorities={options.priority}
          taskTypes={options.taskType}
          groups={options.group}
          defs={defs}
        />
        <FormAttachments idPrefix="edit-" existing={files} className="sm:col-span-2" />
      </ActionForm>
    );
  }
  if (kind === "work") {
    const technicians = await db.user.findMany({ where: { isActive: true, userType: "TECHNICIAN" }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    return (
      <ActionForm action={workTaskAction.bind(null, ctx.parentKind as "problem" | "change" | "release", ctx.parentId, ctx.id)} submitLabel="Save task" className="grid max-w-3xl gap-3 sm:grid-cols-2">
        <WorkTaskFields layout={await taskLayoutFor(t as { templateId?: string | null })} task={t} idPrefix="edit-" technicians={opt(technicians)} priorities={opt(priorities)} taskTypes={opt(taskTypes)} groups={opt(groups)} defs={defs} />
        <FormAttachments idPrefix="edit-" existing={files} className="sm:col-span-2" />
      </ActionForm>
    );
  }
  const [members, milestones] = await Promise.all([
    db.projectMember.findMany({ where: { projectId: ctx.parentId }, orderBy: { user: { name: "asc" } }, include: { user: { select: { id: true, name: true } } } }),
    db.projectMilestone.findMany({ where: { projectId: ctx.parentId, ...LIVE_MILESTONE }, orderBy: { sortOrder: "asc" }, select: { id: true, title: true } }),
  ]);
  return (
    <ProjectTaskFields
      action={projectTaskAction.bind(null, ctx.parentId, ctx.id)}
      idp="edit-"
      values={t}
      members={ownerOptions(members)}
      milestones={milestones.map((m) => ({ value: m.id, label: m.title }))}
      taskOpts={{ priorities: opt(priorities), taskTypes: opt(taskTypes), groups: opt(groups) }}
      layout={await defaultTaskLayout()}
      mode="edit"
      submitLabel="Save task"
      defs={defs}
      files={files}
    />
  );
}
