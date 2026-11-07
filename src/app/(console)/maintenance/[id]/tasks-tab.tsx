// The record's Tasks tab (request maintenance): the tasks added, in order, to each request the
// schedule raises. Those who may change maintenance add, edit, order and remove them; others read.
import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { db } from "@/lib/db";
import { MAX_MAINTENANCE_TASKS } from "@/lib/maintenance/service";
import { addMaintenanceTaskFromTemplateAction, deleteMaintenanceTaskAction, moveMaintenanceTaskAction, saveMaintenanceTaskAction } from "../actions";

const hours = (h: number | null) => (h === null ? "—" : h % 24 === 0 && h > 0 ? `${h / 24} day${h === 24 ? "" : "s"}` : `${h} hour${h === 1 ? "" : "s"}`);
const minutes = (m: number | null) => (m === null ? "—" : m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`);

export async function MaintenanceTasksTab({ scheduleId, canEdit, editing }: { scheduleId: string; canEdit: boolean; editing: string | null }) {
  const named = { select: { name: true } };
  const tasks = await db.maintenanceTask.findMany({
    where: { scheduleId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { owner: named, group: named, priority: named, taskType: named, template: named },
  });
  const edit = editing ? (tasks.find((t) => t.id === editing) ?? null) : null;
  const opt = (r: { id: string; name: string }[]) => r.map((x) => ({ value: x.id, label: x.name }));
  const [technicians, groups, priorities, types, templates] = canEdit
    ? await Promise.all([
        db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        db.priority.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
        db.taskType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        db.taskTemplate.findMany({ where: { isActive: true, OR: [{ modules: { isEmpty: true } }, { modules: { has: "REQUEST" } }] }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
      ])
    : [[], [], [], [], []];
  const full = tasks.length >= MAX_MAINTENANCE_TASKS;

  return (
    <section aria-label="Tasks" className="space-y-4">
      <p className="text-[0.8rem] text-sd-muted">
        Each request this schedule raises gets these tasks, in this order. A task is due the set time after the run; an owner no longer active is left out and the
        task goes to its group.
      </p>
      <Table head={["#", "Title", "Owner", "Group", "Priority", "Task type", "Estimated effort", "Due after", ...(canEdit ? [""] : [])]} empty="No tasks. The requests raised start without any.">
        {tasks.map((t, i) => (
          <tr key={t.id}>
            <Td className="text-sd-muted">{i + 1}</Td>
            <Td>
              <span className="font-medium">{t.title}</span>
              {t.template ? <span className="ml-1 text-[0.7333rem] text-sd-muted">(from {t.template.name})</span> : null}
              {t.description ? <p className="line-clamp-2 text-[0.7333rem] text-sd-muted">{t.description}</p> : null}
            </Td>
            <Td>{t.owner?.name ?? "—"}</Td>
            <Td>{t.group?.name ?? "—"}</Td>
            <Td>{t.priority?.name ?? "—"}</Td>
            <Td>{t.taskType?.name ?? "—"}</Td>
            <Td>{minutes(t.estimatedMinutes)}</Td>
            <Td>{hours(t.dueInHours)}</Td>
            {canEdit ? (
              <Td>
                <span className="flex items-center gap-1">
                  <Link href={`/maintenance/${scheduleId}?tab=tasks&task=${t.id}`} className="text-indigo-700 hover:underline" aria-label={`Edit ${t.title}`}>
                    Edit
                  </Link>
                  {i > 0 ? <ConfirmButton action={moveMaintenanceTaskAction.bind(null, scheduleId, t.id, "up")} label="↑" ariaLabel={`Move ${t.title} up`} variant="ghost" /> : null}
                  {i < tasks.length - 1 ? <ConfirmButton action={moveMaintenanceTaskAction.bind(null, scheduleId, t.id, "down")} label="↓" ariaLabel={`Move ${t.title} down`} variant="ghost" /> : null}
                  <ConfirmButton action={deleteMaintenanceTaskAction.bind(null, scheduleId, t.id)} label="Remove" ariaLabel={`Remove ${t.title}`} variant="ghost" confirm={`Remove the task "${t.title}"? Requests already raised keep theirs.`} />
                </span>
              </Td>
            ) : null}
          </tr>
        ))}
      </Table>

      {canEdit && (edit || !full) ? (
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <div className="rounded border border-slate-200 p-3">
            <h3 className="mb-2 text-sm font-semibold">{edit ? `Edit task: ${edit.title}` : "Add a task"}</h3>
            <ActionForm key={edit?.id ?? "new"} action={saveMaintenanceTaskAction.bind(null, scheduleId, edit?.id ?? null)} submitLabel={edit ? "Save task" : "Add task"}>
              {edit?.templateId ? <input type="hidden" name="templateId" value={edit.templateId} /> : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Title" name="title">
                  <Input name="title" required maxLength={250} defaultValue={edit?.title ?? ""} />
                  <FieldError name="title" />
                </Field>
                <Field label="Group" name="groupId">
                  <Select name="groupId" placeholder="None" options={opt(groups)} defaultValue={edit?.groupId ?? ""} />
                  <FieldError name="groupId" />
                </Field>
                <Field label="Owner" name="ownerId">
                  <Select name="ownerId" placeholder="None" options={opt(technicians)} defaultValue={edit?.ownerId ?? ""} />
                  <FieldError name="ownerId" />
                </Field>
                <Field label="Priority" name="priorityId">
                  <Select name="priorityId" placeholder="None" options={opt(priorities)} defaultValue={edit?.priorityId ?? ""} />
                </Field>
                <Field label="Task type" name="taskTypeId">
                  <Select name="taskTypeId" placeholder="None" options={opt(types)} defaultValue={edit?.taskTypeId ?? ""} />
                </Field>
                <Field label="Estimated effort (minutes)" name="estimatedMinutes">
                  <Input name="estimatedMinutes" type="number" min={0} defaultValue={edit?.estimatedMinutes ?? ""} />
                  <FieldError name="estimatedMinutes" />
                </Field>
                <Field label="Due after (hours)" name="dueInHours" hint="Counted from each run; empty: no due date">
                  <Input name="dueInHours" type="number" min={0} max={8760} defaultValue={edit?.dueInHours ?? ""} />
                  <FieldError name="dueInHours" />
                </Field>
              </div>
              <Field label="Description" name="description">
                <Textarea name="description" maxLength={5000} defaultValue={edit?.description ?? ""} />
              </Field>
            </ActionForm>
            {edit ? (
              <Link href={`/maintenance/${scheduleId}?tab=tasks`} className="mt-2 inline-block text-[0.8rem] text-indigo-700 hover:underline">
                Cancel editing
              </Link>
            ) : null}
          </div>
          {!edit ? (
            <div className="rounded border border-slate-200 p-3">
              <h3 className="mb-2 text-sm font-semibold">Add from a task template</h3>
              {templates.length ? (
                <ActionForm action={addMaintenanceTaskFromTemplateAction.bind(null, scheduleId)} submitLabel="Add from template">
                  <Field label="Task template" name="taskTemplateId">
                    <Select name="taskTemplateId" placeholder="Choose…" options={opt(templates)} defaultValue="" />
                    <FieldError name="taskTemplateId" />
                  </Field>
                </ActionForm>
              ) : (
                <p className="text-[0.8rem] text-sd-muted">No task templates are offered for requests.</p>
              )}
            </div>
          ) : null}
        </div>
      ) : canEdit && full ? (
        <p className="text-[0.8rem] text-sd-muted">A schedule adds {MAX_MAINTENANCE_TASKS} tasks at most.</p>
      ) : null}
    </section>
  );
}
