import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CustomFieldValues } from "@/components/custom-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { parseValues } from "@/lib/requests/custom-fields";
import { Badge, Card, Field, Select, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import type { RequestOptions } from "@/lib/requests/options";
import { formatDateTime } from "@/lib/time";
import { TaskLayoutFields } from "@/components/task-layout-fields";
import { taskLayoutsFor } from "@/lib/tasks/layout-store";
import { formatEffort } from "@/lib/tasks/fields";
import { FormAttachments, type FormFile } from "@/components/form-attachments";
import { filesByRecord } from "@/lib/record-attachments";
import { removeTask, setTaskStatus, taskAction, moveRequestTaskAction } from "../actions";
import { taskFromTemplateAction } from "../tool-actions";

const STATUS: Record<string, { label: string; color: string }> = {
  OPEN: { label: "Open", color: "#2563eb" },
  IN_PROGRESS: { label: "In progress", color: "#7c3aed" },
  ON_HOLD: { label: "On hold", color: "#d97706" },
  COMPLETED: { label: "Completed", color: "#16a34a" },
  CANCELED: { label: "Canceled", color: "#94a3b8" },
};

export async function TasksTab({ requestId, options, canEdit }: { requestId: string; options: RequestOptions; canEdit: boolean }) {
  const tasks = await db.requestTask.findMany({
    where: { requestId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { owner: { select: { name: true } }, taskType: { select: { name: true } }, priority: { select: { name: true, color: true } } },
  });
  const done = tasks.filter((t) => t.status === "COMPLETED" || t.status === "CANCELED").length;
  const templates = canEdit
    ? await db.taskTemplate.findMany({ where: { isActive: true, OR: [{ modules: { isEmpty: true } }, { modules: { has: "REQUEST" } }] }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } })
    : [];
  const defs = await recordFieldDefs("TASK");
  const pickers = { technicians: options.technician, priorities: options.priority, taskTypes: options.taskType, groups: options.group };
  // Each task's form follows its template's task layout, the add form the default one.
  const layouts = await taskLayoutsFor(tasks);
  // Phase 194: each task's files for its edit form, in one query.
  const files = canEdit ? await filesByRecord("requestTask", tasks.map((t) => t.id)) : new Map<string, FormFile[]>();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-slate-500">
          {done} of {tasks.length} tasks finished.
        </p>
        {templates.length ? (
          // Phase 237: the Actions menu's "Add task from template" lands here.
          <div id="task-from-template" className="scroll-mt-20">
            <ActionForm action={taskFromTemplateAction.bind(null, requestId)} submitLabel="Add from template" className="flex flex-wrap items-end gap-2">
              <Field label="Task template" name="taskTemplateId" id="task-template">
                <Select id="task-template" name="taskTemplateId" placeholder="— Choose —" options={templates.map((t) => ({ value: t.id, label: t.name }))} />
                <FieldError name="taskTemplateId" />
              </Field>
            </ActionForm>
          </div>
        ) : null}
      </div>
      <div className="[&_td]:px-3 [&_th]:px-3">
      <Table head={["Task", "Owner", "Due", "Status"]} empty="No tasks.">
        {tasks.map((t) => (
          <tr key={t.id}>
            <Td className="min-w-[11rem]">
              <div className="font-medium">
                <Link href={`/tasks/request/${t.id}`} className="text-indigo-700 hover:underline">
                  {t.title}
                </Link>
              </div>
              {t.taskType ? <div className="text-xs text-slate-500">{t.taskType.name}</div> : null}
              {t.description ? <div className="text-xs whitespace-pre-wrap text-slate-600">{t.description}</div> : null}
              <TaskFacts task={t} />
              {defs.length ? (
                <div className="mt-1">
                  <CustomFieldValues defs={defs} values={parseValues(t.customFields)} />
                </div>
              ) : null}
              {/* Phase 508: under the name; a column of their own left the name a few letters wide beside Properties. */}
              {canEdit ? (
                <div className="-ml-2 mt-1 flex flex-wrap whitespace-nowrap [&_button]:px-2 sm:[&_button]:h-7">
                  {t.status !== "COMPLETED" ? <ConfirmButton action={setTaskStatus.bind(null, requestId, t.id, "COMPLETED")} label="Complete" variant="ghost" /> : null}
                  {t.status === "OPEN" ? <ConfirmButton action={setTaskStatus.bind(null, requestId, t.id, "IN_PROGRESS")} label="Start" variant="ghost" /> : null}
                  {t.status === "COMPLETED" || t.status === "CANCELED" ? (
                    <ConfirmButton action={setTaskStatus.bind(null, requestId, t.id, "OPEN")} label="Reopen" variant="ghost" />
                  ) : (
                    <ConfirmButton action={setTaskStatus.bind(null, requestId, t.id, "CANCELED")} label="Cancel" variant="ghost" />
                  )}
                  <ConfirmButton action={removeTask.bind(null, requestId, t.id)} label="Delete" variant="ghost" confirm="Delete this task?" />
                  <ConfirmButton action={moveRequestTaskAction.bind(null, requestId, t.id, "up")} label="↑" ariaLabel={`Move ${t.title} up`} variant="ghost" />
                  <ConfirmButton action={moveRequestTaskAction.bind(null, requestId, t.id, "down")} label="↓" ariaLabel={`Move ${t.title} down`} variant="ghost" />
                </div>
              ) : null}
              {canEdit ? (
                <details className="@container">
                  <summary className="cursor-pointer text-xs text-indigo-700">Edit details</summary>
                  <ActionForm action={taskAction.bind(null, requestId, t.id)} submitLabel="Save task" className="mt-2 grid gap-3 @lg:grid-cols-2 @max-lg:[&_*]:col-auto!">
                    <TaskLayoutFields layout={layouts.of(t)} variant="request" mode="edit" values={t} idPrefix={`t-${t.id}-`} {...pickers} defs={defs} />
                    <FormAttachments idPrefix={`t-${t.id}-`} existing={files.get(t.id)} className="@lg:col-span-2" />
                  </ActionForm>
                </details>
              ) : null}
            </Td>
            <Td>{t.owner?.name ?? "—"}</Td>
            <Td>{t.dueAt ? formatDateTime(t.dueAt) : "—"}</Td>
            <Td>
              <Badge color={STATUS[t.status].color}>{STATUS[t.status].label}</Badge>
            </Td>
          </tr>
        ))}
      </Table>
      </div>
      {canEdit ? (
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-semibold">Add task</h2>
          <ActionForm action={taskAction.bind(null, requestId, null)} submitLabel="Add task" className="grid gap-3 sm:grid-cols-2">
            <TaskLayoutFields layout={layouts.fallback} variant="request" mode="add" {...pickers} defs={defs} />
            <FormAttachments className="sm:col-span-2" />
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}

type Facts = {
  priority?: { name: string } | null;
  scheduledStart: Date | null;
  scheduledEnd: Date | null;
  estimatedMinutes: number | null;
  percentComplete: number | null;
  additionalCost: unknown;
};

/** One line of the shared task fields that are set. */
function TaskFacts({ task }: { task: Facts }) {
  const facts = [
    task.priority ? `Priority ${task.priority.name}` : "",
    task.scheduledStart ? `Scheduled ${formatDateTime(task.scheduledStart)}${task.scheduledEnd ? ` – ${formatDateTime(task.scheduledEnd)}` : ""}` : "",
    task.estimatedMinutes ? `Effort ${formatEffort(task.estimatedMinutes)}` : "",
    task.percentComplete !== null ? `${task.percentComplete}% done` : "",
    task.additionalCost !== null && task.additionalCost !== undefined ? `Cost ${String(task.additionalCost)}` : "",
  ].filter(Boolean);
  return facts.length ? <div className="text-xs text-slate-500">{facts.join(" · ")}</div> : null;
}
