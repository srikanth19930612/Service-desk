import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CustomFieldValues } from "@/components/custom-field-inputs";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { parseValues } from "@/lib/requests/custom-fields";
import { Badge, Card, Field, Input, Select, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import type { RequestOptions } from "@/lib/requests/options";
import { formatDateTime } from "@/lib/time";
import { TaskFieldInputs } from "@/components/task-field-inputs";
import { toLocalInput } from "@/lib/local-time";
import { formatEffort } from "@/lib/tasks/fields";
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-slate-500">
          {done} of {tasks.length} tasks finished.
        </p>
        {templates.length ? (
          <ActionForm action={taskFromTemplateAction.bind(null, requestId)} submitLabel="Add from template" className="flex flex-wrap items-end gap-2">
            <Field label="Task template" name="taskTemplateId" id="task-template">
              <Select id="task-template" name="taskTemplateId" placeholder="— Choose —" options={templates.map((t) => ({ value: t.id, label: t.name }))} />
              <FieldError name="taskTemplateId" />
            </Field>
          </ActionForm>
        ) : null}
      </div>
      <Table head={["Task", "Owner", "Due", "Status", ""]} empty="No tasks.">
        {tasks.map((t) => (
          <tr key={t.id}>
            <Td>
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
            </Td>
            <Td>{t.owner?.name ?? "—"}</Td>
            <Td>{t.dueAt ? formatDateTime(t.dueAt) : "—"}</Td>
            <Td>
              <Badge color={STATUS[t.status].color}>{STATUS[t.status].label}</Badge>
            </Td>
            <Td className="text-right whitespace-nowrap">
              {canEdit ? (
                <div className="flex justify-end gap-1">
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
                <details className="mt-1 text-left">
                  <summary className="cursor-pointer text-right text-xs text-indigo-700">Edit details</summary>
                  <ActionForm action={taskAction.bind(null, requestId, t.id)} submitLabel="Save task" className="mt-2 grid w-[36rem] max-w-full gap-3 whitespace-normal sm:grid-cols-2">
                    <TaskBaseFields options={options} idPrefix={`t-${t.id}-`} values={t} />
                    <TaskFieldInputs idPrefix={`t-${t.id}-`} values={t} priorities={options.priority} groups={options.group} />
                    {defs.length ? (
                      <div className="sm:col-span-2">
                        <RecordFieldInputs defs={defs} values={t.customFields} idPrefix={`t-${t.id}-`} />
                      </div>
                    ) : null}
                  </ActionForm>
                </details>
              ) : null}
            </Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-semibold">Add task</h2>
          <ActionForm action={taskAction.bind(null, requestId, null)} submitLabel="Add task" className="grid gap-3 sm:grid-cols-2">
            <TaskBaseFields options={options} />
            <details className="sm:col-span-2">
              <summary className="cursor-pointer text-[0.8667rem] font-medium text-indigo-700">More details (priority, schedule, effort, cost)</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <TaskFieldInputs priorities={options.priority} groups={options.group} />
              </div>
            </details>
            {defs.length ? (
              <div className="sm:col-span-2">
                <RecordFieldInputs defs={defs} values={{}} />
              </div>
            ) : null}
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}

type TaskRow = {
  title: string;
  description: string | null;
  ownerId: string | null;
  taskTypeId: string | null;
  dueAt: Date | null;
};

/** Title, owner, type, due date and description: the fields every task form starts with. */
function TaskBaseFields({ options, idPrefix = "", values }: { options: RequestOptions; idPrefix?: string; values?: TaskRow }) {
  const id = (k: string) => `${idPrefix}${k}`;
  return (
    <>
      <Field label="Title" name="title" id={id("title")}>
        <Input id={id("title")} name="title" defaultValue={values?.title ?? ""} />
        <FieldError name="title" />
      </Field>
      <Field label="Owner" name="ownerId" id={id("ownerId")}>
        <Select id={id("ownerId")} name="ownerId" options={options.technician} placeholder="— None —" defaultValue={values?.ownerId ?? ""} />
      </Field>
      <Field label="Type" name="taskTypeId" id={id("taskTypeId")}>
        <Select id={id("taskTypeId")} name="taskTypeId" options={options.taskType} placeholder="— None —" defaultValue={values?.taskTypeId ?? ""} />
      </Field>
      <Field label="Due" name="dueAt" id={id("dueAt")}>
        <Input id={id("dueAt")} name="dueAt" type="datetime-local" defaultValue={values?.dueAt ? toLocalInput(values.dueAt) : ""} />
      </Field>
      <Field label="Description" name="description" id={id("description")}>
        <Input id={id("description")} name="description" defaultValue={values?.description ?? ""} />
      </Field>
    </>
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
