import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CustomFieldValues } from "@/components/custom-field-inputs";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { parseValues } from "@/lib/requests/custom-fields";
import { Badge, Card, Field, Input, Select, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import type { RequestOptions } from "@/lib/requests/options";
import { formatDateTime } from "@/lib/time";
import { removeTask, setTaskStatus, taskAction } from "../actions";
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
    include: { owner: { select: { name: true } }, taskType: { select: { name: true } } },
  });
  const done = tasks.filter((t) => t.status === "COMPLETED" || t.status === "CANCELED").length;
  const templates = canEdit
    ? await db.taskTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } })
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
              <div className="font-medium">{t.title}</div>
              {t.taskType ? <div className="text-xs text-slate-500">{t.taskType.name}</div> : null}
              {t.description ? <div className="text-xs whitespace-pre-wrap text-slate-600">{t.description}</div> : null}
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
                </div>
              ) : null}
            </Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-semibold">Add task</h2>
          <ActionForm action={taskAction.bind(null, requestId, null)} submitLabel="Add task" className="grid gap-3 sm:grid-cols-2">
            <Field label="Title" name="title">
              <Input name="title" />
              <FieldError name="title" />
            </Field>
            <Field label="Owner" name="ownerId">
              <Select name="ownerId" options={options.technician} placeholder="— None —" />
            </Field>
            <Field label="Type" name="taskTypeId">
              <Select name="taskTypeId" options={options.taskType} placeholder="— None —" />
            </Field>
            <Field label="Due" name="dueAt">
              <Input name="dueAt" type="datetime-local" />
            </Field>
            <Field label="Description" name="description">
              <Input name="description" />
            </Field>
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
