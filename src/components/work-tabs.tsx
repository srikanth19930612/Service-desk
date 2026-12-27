import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { WorkNoteEdit } from "@/components/work-note-edit";
// Notes, tasks, time spent and history tabs shared by problems, changes and releases.
import { totalCost } from "@/lib/costs";
import { moneyFormatter } from "@/lib/money";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CustomFieldValues } from "@/components/custom-field-inputs";
import { Badge, Card, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { recordFieldDefs } from "@/lib/record-fields";
import { parseValues } from "@/lib/requests/custom-fields";
import { addLogAction, addNoteAction, addTaskAction, deleteLogAction, deleteNoteAction, deleteTaskAction, moveTaskAction, taskStatusAction, updateTaskAction } from "@/app/(console)/work-actions";
import type { TaskFieldValues } from "@/components/task-field-inputs";
import { TaskLayoutFields } from "@/components/task-layout-fields";
import { FormAttachments, type FormFile } from "@/components/form-attachments";
import { filesByRecord } from "@/lib/record-attachments";
import { DEFAULT_TASK_LAYOUT, type TaskLayoutShape } from "@/lib/tasks/layout";
import { taskLayoutsFor } from "@/lib/tasks/layout-store";
import { formatEffort } from "@/lib/tasks/fields";
import { db } from "@/lib/db";
import { requestRefs } from "@/lib/requests/refs";
import type { FieldChange } from "@/lib/requests/history";
import { formatDateTime, formatDuration } from "@/lib/time";
import { historyDateText, isDayField } from "@/lib/history-values";
import { OWNERS, ownerWhere, type Owner } from "@/lib/work/items";

type Opt = { value: string; label: string };

const TASK_STATUS: Record<string, { label: string; color: string }> = {
  OPEN: { label: "Open", color: "#2563eb" },
  IN_PROGRESS: { label: "In progress", color: "#7c3aed" },
  ON_HOLD: { label: "On hold", color: "#d97706" },
  COMPLETED: { label: "Completed", color: "#16a34a" },
  CANCELED: { label: "Canceled", color: "#94a3b8" },
};

/** `canDeleteAnyNote` (Phase 322): the person may delete the record, and so anyone's note on it. */
export async function NotesTab({ owner, userId, canEdit, canDeleteAnyNote = false }: { owner: Owner; userId: string; canEdit: boolean; canDeleteAnyNote?: boolean }) {
  const notes = await db.workNote.findMany({
    where: ownerWhere(owner),
    orderBy: { createdAt: "desc" },
    include: { author: { select: { name: true } } },
  });
  return (
    <div className="space-y-4">
      {canEdit ? (
        // Phase 197: the record's Actions > Add note comes here.
        <Card id="add-note" className="scroll-mt-4 p-4">
          <ActionForm action={addNoteAction.bind(null, owner.kind, owner.id)} submitLabel="Add note" className="space-y-3">
            <Field label="Note" name="body">
              <Textarea name="body" rows={3} />
              <FieldError name="body" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
      {notes.length === 0 ? <p className="text-sm text-slate-500">No notes yet.</p> : null}
      <ul className="space-y-3">
        {notes.map((n) => (
          <li key={n.id} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
            <div className="mb-1 flex items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                <span className="font-medium text-slate-700">{n.author?.name ?? "Someone"}</span> · {formatDateTime(n.createdAt)}
              </span>
              {canEdit && (n.authorId === userId || canDeleteAnyNote) ? (
                <ConfirmButton action={deleteNoteAction.bind(null, owner.kind, owner.id, n.id)} label="Delete" variant="ghost" confirm="Delete this note?" />
              ) : null}
            </div>
            <p className="whitespace-pre-wrap">{n.body}</p>
            {/* Phase 319: the author edits their note, as they may delete it. */}
            {canEdit && n.authorId === userId ? <WorkNoteEdit owner={owner} note={n} /> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export async function TasksTab({
  owner,
  canEdit,
  technicians,
  stage,
  stageLabels,
  added,
}: {
  owner: Owner;
  canEdit: boolean;
  technicians: Opt[];
  /** When set, only this stage's tasks are shown and new tasks belong to it. */
  stage?: string | null;
  stageLabels?: Record<string, string>;
  /** Phase 198: how many tasks Add task from template just added (from the address). */
  added?: string | string[];
}) {
  const sorted = { orderBy: [{ sortOrder: "asc" as const }, { name: "asc" as const }] };
  const [tasks, priorityRows, typeRows, groupRows] = await Promise.all([
    db.workTask.findMany({
      where: { ...ownerWhere(owner), ...(stage ? { stage } : {}) },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: { owner: { select: { name: true } }, priority: { select: { name: true } }, taskType: { select: { name: true } }, group: { select: { name: true } } },
    }),
    canEdit ? db.priority.findMany({ where: { isActive: true }, ...sorted }) : [],
    canEdit ? db.taskType.findMany({ where: { isActive: true }, ...sorted }) : [],
    canEdit ? db.technicianGroup.findMany({ orderBy: { name: "asc" } }) : [],
  ]);
  const opt = (rows: { id: string; name: string }[]) => rows.map((r) => ({ value: r.id, label: r.name }));
  const priorities = opt(priorityRows);
  const taskTypes = opt(typeRows);
  const groups = opt(groupRows);
  // Phase 198: a task added from a task template follows the template's layout; the others, and the add form, the default one.
  const layouts = await taskLayoutsFor(tasks);
  const layout = layouts.fallback;
  // Phase 194: each task's files for its edit form, in one query.
  const files = canEdit ? await filesByRecord("workTask", tasks.map((t) => t.id)) : new Map<string, FormFile[]>();
  const done = tasks.filter((t) => t.status === "COMPLETED" || t.status === "CANCELED").length;
  // Stage pages show one task form per stage, so element ids carry the stage.
  const idp = stage ? `task-${stage}-` : "";
  const defs = await recordFieldDefs("TASK");
  return (
    <div className="space-y-4">
      {/* Back from Add task from template. */}
      {typeof added === "string" && /^\d{1,2}$/.test(added) && !stage ? (
        <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          {added} task(s) added from templates.
        </p>
      ) : null}
      <p className="text-sm text-slate-500">
        {done} of {tasks.length} tasks finished.
      </p>
      <div className="[&_td]:px-3 [&_th]:px-3">
      <Table head={["Task", "Owner", "Due", "Status"]} empty="No tasks.">
        {tasks.map((t) => (
          <tr key={t.id}>
            <Td className="min-w-[11rem]">
              <div className="font-medium">
                <Link href={`/tasks/work/${t.id}`} className="text-indigo-700 hover:underline">
                  {t.title}
                </Link>
              </div>
              {t.stage && stageLabels && !stage ? <div className="text-xs text-slate-500">{stageLabels[t.stage] ?? t.stage}</div> : null}
              {t.description ? <div className="text-xs whitespace-pre-wrap text-slate-600">{t.description}</div> : null}
              <div className="text-xs text-slate-500">
                {[
                  t.priority ? `Priority ${t.priority.name}` : "",
                  t.taskType?.name ?? "",
                  t.group ? `Group ${t.group.name}` : "",
                  t.scheduledStart ? `Scheduled ${formatDateTime(t.scheduledStart)}` : "",
                  t.estimatedMinutes ? `Effort ${formatEffort(t.estimatedMinutes)}` : "",
                  t.percentComplete !== null ? `${t.percentComplete}% done` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              {defs.length ? (
                <div className="mt-1">
                  <CustomFieldValues defs={defs} values={parseValues(t.customFields)} />
                </div>
              ) : null}
              {/* Phase 508: under the name; a column of their own left the name a few letters wide beside Properties. */}
              {canEdit ? (
                <div className="-ml-2 mt-1 flex flex-wrap whitespace-nowrap [&_button]:px-2 sm:[&_button]:h-7">
                  {t.status !== "COMPLETED" && t.status !== "CANCELED" ? (
                    <ConfirmButton action={taskStatusAction.bind(null, owner.kind, owner.id, t.id, "COMPLETED")} label="Complete" variant="ghost" />
                  ) : (
                    <ConfirmButton action={taskStatusAction.bind(null, owner.kind, owner.id, t.id, "OPEN")} label="Reopen" variant="ghost" />
                  )}
                  {t.status === "OPEN" ? <ConfirmButton action={taskStatusAction.bind(null, owner.kind, owner.id, t.id, "IN_PROGRESS")} label="Start" variant="ghost" /> : null}
                  {t.status !== "COMPLETED" && t.status !== "CANCELED" ? (
                    <ConfirmButton action={taskStatusAction.bind(null, owner.kind, owner.id, t.id, "CANCELED")} label="Cancel" variant="ghost" />
                  ) : null}
                  <ConfirmButton action={deleteTaskAction.bind(null, owner.kind, owner.id, t.id)} label="Delete" variant="ghost" confirm="Delete this task?" />
                  <ConfirmButton action={moveTaskAction.bind(null, owner.kind, owner.id, t.id, "up")} label="↑" ariaLabel={`Move ${t.title} up`} variant="ghost" />
                  <ConfirmButton action={moveTaskAction.bind(null, owner.kind, owner.id, t.id, "down")} label="↓" ariaLabel={`Move ${t.title} down`} variant="ghost" />
                </div>
              ) : null}
              {canEdit ? (
                <details className="@container">
                  <summary className="cursor-pointer text-xs text-indigo-700">Edit details</summary>
                  <ActionForm action={updateTaskAction.bind(null, owner.kind, owner.id, t.id)} submitLabel="Save task" className="mt-2 grid gap-3 @lg:grid-cols-2 @max-lg:[&_*]:col-auto!">
                    <WorkTaskFields layout={layouts.of(t)} task={t} idPrefix={`${idp}t-${t.id}-`} technicians={technicians} priorities={priorities} taskTypes={taskTypes} groups={groups} defs={defs} />
                    <FormAttachments idPrefix={`${idp}t-${t.id}-`} existing={files.get(t.id)} className="@lg:col-span-2" />
                  </ActionForm>
                </details>
              ) : null}
            </Td>
            <Td>{t.owner?.name ?? "—"}</Td>
            <Td>{t.dueAt ? formatDateTime(t.dueAt) : "—"}</Td>
            <Td>
              <Badge color={TASK_STATUS[t.status].color}>{TASK_STATUS[t.status].label}</Badge>
            </Td>
          </tr>
        ))}
      </Table>
      </div>
      {canEdit ? (
        // Phase 197: the record's Actions > Add task comes here (a stage's own form has the stage in its id).
        <Card id={stage ? `add-task-${stage}` : "add-task"} className="scroll-mt-4 p-4">
          <h3 className="mb-3 text-sm font-semibold">Add a task</h3>
          <ActionForm action={addTaskAction.bind(null, owner.kind, owner.id, stage ?? null)} submitLabel="Add task" className="grid gap-3 sm:grid-cols-2">
            <TaskLayoutFields layout={layout} variant="work" mode="add" idPrefix={idp} technicians={technicians} priorities={priorities} taskTypes={taskTypes} groups={groups} defs={defs} />
            <FormAttachments idPrefix={idp} className="sm:col-span-2" />
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}

/**
 * The reference's Time Sheet: each member's time spent and charges (their own cost, other
 * charges, total), with a TOTAL row. `where` picks the time entries counted.
 */
export async function TimeSheetSummary({ where, label = "Time sheet" }: { where: Prisma.TimeEntryWhereInput; label?: string }) {
  const logs = await db.timeEntry.findMany({ where, select: { minutes: true, cost: true, otherCharges: true, technicianId: true, technician: { select: { name: true } } } });
  const money = await moneyFormatter();
  const rows = new Map<string, { name: string; minutes: number; cost: number; other: number }>();
  for (const l of logs) {
    const key = l.technicianId ?? "";
    const r = rows.get(key) ?? { name: l.technician?.name ?? "Someone", minutes: 0, cost: 0, other: 0 };
    r.minutes += l.minutes;
    r.cost += Number(l.cost);
    r.other += Number(l.otherCharges);
    rows.set(key, r);
  }
  const list = [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
  const sum = list.reduce((t, r) => ({ minutes: t.minutes + r.minutes, cost: t.cost + r.cost, other: t.other + r.other }), { minutes: 0, cost: 0, other: 0 });
  return (
    <section aria-label={label}>
      <Table head={["Member", "Time spent", "Technician charges", "Other charges", "Total"]} empty="No time logged.">
        {list.map((r) => (
          <tr key={r.name}>
            <Td>{r.name}</Td>
            <Td className="tabular-nums">{formatDuration(r.minutes)}</Td>
            <Td className="tabular-nums">{money(r.cost)}</Td>
            <Td className="tabular-nums">{money(r.other)}</Td>
            <Td className="tabular-nums">{money(r.cost + r.other)}</Td>
          </tr>
        ))}
        {list.length ? (
          <tr className="font-semibold">
            <Td>Total</Td>
            <Td className="tabular-nums">{formatDuration(sum.minutes)}</Td>
            <Td className="tabular-nums">{money(sum.cost)}</Td>
            <Td className="tabular-nums">{money(sum.other)}</Td>
            <Td className="tabular-nums">{money(sum.cost + sum.other)}</Td>
          </tr>
        ) : null}
      </Table>
    </section>
  );
}

export async function TimeTab({ owner, userId, canEdit, types }: { owner: Owner; userId: string; canEdit: boolean; types: Opt[] }) {
  const logs = await db.timeEntry.findMany({
    where: ownerWhere(owner),
    orderBy: { loggedAt: "desc" },
    include: { technician: { select: { name: true } }, type: { select: { name: true } } },
  });
  const total = logs.reduce((n, l) => n + l.minutes, 0);
  const money = await moneyFormatter();
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">
        Total: {total ? formatDuration(total) : "none"} · cost {money(totalCost(logs))}
      </p>
      <Table head={["Who", "When", "Time", "Cost", "Type", "Notes", ""]} empty="No time logged.">
        {logs.map((l) => (
          <tr key={l.id}>
            <Td>{l.technician?.name ?? "—"}</Td>
            <Td>{formatDateTime(l.loggedAt)}</Td>
            <Td className="tabular-nums">{formatDuration(l.minutes)}</Td>
            <Td className="tabular-nums">{money(Number(l.cost) + Number(l.otherCharges))}</Td>
            <Td>{l.type?.name ?? "—"}</Td>
            <Td className="whitespace-pre-wrap">{l.description ?? ""}</Td>
            <Td className="text-right">
              {canEdit && l.technicianId === userId ? (
                <ConfirmButton action={deleteLogAction.bind(null, owner.kind, owner.id, l.id)} label="Delete" variant="ghost" confirm="Delete this entry?" />
              ) : null}
            </Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        // Phase 197: the record's Actions > Add worklog comes here.
        <Card id="add-worklog" className="scroll-mt-4 p-4">
          <h3 className="mb-3 text-sm font-semibold">Log time</h3>
          <ActionForm action={addLogAction.bind(null, owner.kind, owner.id)} submitLabel="Log time" className="grid gap-3 sm:grid-cols-4">
            <Field label="Hours" name="hours">
              <Input name="hours" type="number" min={0} step="0.25" />
            </Field>
            <Field label="Minutes" name="minutes">
              <Input name="minutes" type="number" min={0} />
              <FieldError name="minutes" />
            </Field>
            <Field label="Type" name="typeId">
              <Select name="typeId" options={types} placeholder="— None —" />
            </Field>
            <Field label="Notes" name="description">
              <Input name="description" />
            </Field>
            <Field label="Other charges" name="otherCharges">
              <Input name="otherCharges" inputMode="decimal" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}

const ACTION_LABELS: Record<string, string> = {
  "note.added": "Note added",
  "note.deleted": "Note deleted",
  "note.edited": "Note edited",
  "task.created": "Task added",
  "task.updated": "Task updated",
  "task.deleted": "Task deleted",
  "worklog.added": "Time logged",
  "worklog.deleted": "Time entry deleted",
  "problem.created": "Problem created",
  "problem.updated": "Updated",
  "problem.request_linked": "Request linked",
  "problem.request_unlinked": "Request unlinked",
  "problem.trashed": "Moved to trash",
  "problem.restored": "Restored from trash",
  "problem.change_linked": "Change linked",
  "asset.linked": "Asset linked",
  "asset.unlinked": "Asset unlinked",
  "ci.linked": "CI linked",
  "ci.unlinked": "CI unlinked",
  "problem.change_unlinked": "Change unlinked",
  "problem.notified": "Notification sent",
  "approval.level_added": "Approval level added",
  "approval.level_deleted": "Approval level deleted",
  "approval.sent": "Sent for approval",
  "approval.approved": "Approved",
  "approval.rejected": "Rejected",
  // Phase 262: ad-hoc delegation of one problem approval.
  "approval.delegated": "Approval delegated",
  "approval.delegation_taken_back": "Approval taken back",
  "approval.moved": "Approval moved to someone else",
  "attachment.added": "File attached",
  "attachment.removed": "Attachment removed",
};

export async function HistoryTab({ owner, entity, labels = {} }: { owner?: Owner; entity?: { type: string; id: string }; labels?: Record<string, string> }) {
  const target = entity ?? (owner ? { type: OWNERS[owner.kind].entity, id: owner.id } : null);
  if (!target) return null;
  const entries = await db.auditLog.findMany({
    where: { entityType: target.type, entityId: target.id },
    orderBy: { createdAt: "desc" },
    take: 300,
    include: { actor: { select: { name: true } } },
  });
  const refOf = await requestRefs(entries.flatMap((e) => (typeof (e.changes as { request?: unknown } | null)?.request === "number" ? [(e.changes as { request: number }).request] : [])));
  // Phase 276: only a whole date and time is shown as one (a title can begin like a date). Phase
  // 332: a field holding a day (an order's Required by, a contract's end) shows that day, no time.
  const show = (v: string | null, field: string) => {
    if (v === null) return "empty";
    return historyDateText(v, isDayField(target.type, field)) ?? v;
  };
  const all = { ...ACTION_LABELS, ...labels };
  return (
    <ol className="space-y-3">
      {entries.map((e) => {
        const data = (e.changes ?? {}) as { changes?: FieldChange[]; title?: string; request?: number; minutes?: number; status?: string; detail?: string };
        return (
          <li key={e.id} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
            <div className="flex flex-wrap gap-2 text-xs text-slate-500">
              <span className="font-medium text-slate-700">{e.actorType === "system" ? "System" : (e.actor?.name ?? "Someone")}</span>
              <span>{all[e.action] ?? e.action}</span>
              <span>· {formatDateTime(e.createdAt)}</span>
            </div>
            {data.changes?.length ? (
              <ul className="mt-1 space-y-0.5">
                {data.changes.map((c, i) => (
                  <li key={i}>
                    <span className="text-slate-500">{c.label}:</span> <span className="line-through decoration-slate-300">{show(c.from, c.field)}</span> → <span>{show(c.to, c.field)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {data.title ? <div className="mt-1 text-xs text-slate-500">{data.title}</div> : null}
            {data.detail ? <div className="mt-1 text-xs text-slate-500">{data.detail}</div> : null}
            {data.request ? <div className="mt-1 text-xs text-slate-500">Request {refOf(data.request)}</div> : null}
            {data.minutes ? <div className="mt-1 text-xs text-slate-500">{formatDuration(data.minutes)}</div> : null}
          </li>
        );
      })}
    </ol>
  );
}

type WorkTaskValues = TaskFieldValues & { id: string; title: string; ownerId: string | null; dueAt: Date | null; description: string | null; customFields: unknown };

/** A problem's, change's or release's task form fields: on its Tasks tab and on the task's own page. */
export function WorkTaskFields({
  layout = DEFAULT_TASK_LAYOUT,
  task: t,
  idPrefix,
  technicians,
  priorities,
  taskTypes,
  groups,
  defs,
}: {
  /** The task layout (the default one: these tasks come from no template). */
  layout?: TaskLayoutShape;
  task: WorkTaskValues;
  idPrefix: string;
  technicians: Opt[];
  priorities: Opt[];
  taskTypes: Opt[];
  groups: Opt[];
  defs: Awaited<ReturnType<typeof recordFieldDefs>>;
}) {
  return <TaskLayoutFields layout={layout} variant="work" mode="edit" values={t} idPrefix={idPrefix} technicians={technicians} priorities={priorities} taskTypes={taskTypes} groups={groups} defs={defs} />;
}
