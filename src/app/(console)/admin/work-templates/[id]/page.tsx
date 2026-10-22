import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { deleteChecklistTemplate, deleteTaskTemplate, saveChecklistTemplate, saveTaskTemplate } from "../actions";
import { TaskFieldInputs } from "@/components/task-field-inputs";
import { TASK_TEMPLATE_MODULE_LABEL, TASK_TEMPLATE_MODULES } from "@/lib/tasks/fields";

/** One page for both kinds: ids are "checklist-<id>" / "task-<id>", or "checklist-new" / "task-new". */
export default async function WorkTemplateEdit({ params }: PageProps<"/admin/work-templates/[id]">) {
  await requireAdmin("admin.templates");
  const { id: raw } = await params;
  const m = /^(checklist|task)-(.+)$/.exec(raw);
  if (!m) notFound();
  const [, kind, id] = m;
  const isNew = id === "new";
  const back = { href: "/admin/work-templates", label: "Checklists and task templates" };

  if (kind === "checklist") {
    const row = isNew ? null : await db.checklistTemplate.findUnique({ where: { id } });
    if (!isNew && !row) notFound();
    return (
      <div>
        <PageHeader back={back}
          title={isNew ? "New checklist" : row!.name}
          actions={!isNew ? <ConfirmButton action={deleteChecklistTemplate.bind(null, id)} label="Delete" variant="danger" confirm="Delete this checklist? Checklists already on requests stay." /> : null}
        />
        <ActionForm action={saveChecklistTemplate.bind(null, isNew ? null : id)}>
          <Field label="Name" name="name">
            <Input name="name" defaultValue={row?.name} maxLength={120} />
            <FieldError name="name" />
          </Field>
          <Field label="Description" name="description">
            <Input name="description" defaultValue={row?.description ?? ""} maxLength={500} />
          </Field>
          <Field label="Items" name="items" hint="One per line, up to 100.">
            <Textarea name="items" rows={10} defaultValue={row?.items.join("\n") ?? ""} />
            <FieldError name="items" />
          </Field>
          <div className="flex items-end gap-6">
            <Field label="Order" name="sortOrder">
              <Input name="sortOrder" type="number" min={0} defaultValue={row?.sortOrder ?? 0} className="w-28" />
            </Field>
            <Checkbox name="isActive" label="Active" defaultChecked={row?.isActive ?? true} />
          </div>
        </ActionForm>
      </div>
    );
  }

  const [row, types, groups, priorities] = await Promise.all([
    isNew ? null : db.taskTemplate.findUnique({ where: { id } }),
    db.taskType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.priority.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  if (!isNew && !row) notFound();
  return (
    <div>
      <PageHeader back={back}
        title={isNew ? "New task template" : row!.name}
        actions={!isNew ? <ConfirmButton action={deleteTaskTemplate.bind(null, id)} label="Delete" variant="danger" confirm="Delete this task template?" /> : null}
      />
      <ActionForm action={saveTaskTemplate.bind(null, isNew ? null : id)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name" hint="What technicians pick from the list.">
            <Input name="name" defaultValue={row?.name} maxLength={120} />
            <FieldError name="name" />
          </Field>
          <Field label="Task title" name="title">
            <Input name="title" defaultValue={row?.title} maxLength={250} />
            <FieldError name="title" />
          </Field>
          <Field label="Task type" name="taskTypeId">
            <Select name="taskTypeId" placeholder="— None —" defaultValue={row?.taskTypeId ?? ""} options={types.map((t) => ({ value: t.id, label: t.name }))} />
          </Field>
          <Field label="Group" name="groupId">
            <Select name="groupId" placeholder="— None —" defaultValue={row?.groupId ?? ""} options={groups.map((g) => ({ value: g.id, label: g.name }))} />
          </Field>
          <Field label="Due after (hours)" name="dueInHours" hint="Empty: no due date.">
            <Input name="dueInHours" type="number" min={1} defaultValue={row?.dueInHours ?? ""} />
            <FieldError name="dueInHours" />
          </Field>
          <Field label="Order" name="sortOrder">
            <Input name="sortOrder" type="number" min={0} defaultValue={row?.sortOrder ?? 0} />
          </Field>
          <TaskFieldInputs noEndReminder values={row ?? {}} priorities={priorities.map((p) => ({ value: p.id, label: p.name }))} showSchedule={false} showPercent={false} />
        </div>
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium text-slate-700">Offered in</legend>
          <p className="text-xs text-slate-500">Tick none to offer it everywhere.</p>
          <div className="flex flex-wrap gap-4">
            {TASK_TEMPLATE_MODULES.map((m) => (
              <label key={m} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="modules" value={m} defaultChecked={row?.modules.includes(m) ?? false} />
                {TASK_TEMPLATE_MODULE_LABEL[m]}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Description" name="description">
          <Textarea name="description" rows={4} defaultValue={row?.description ?? ""} />
        </Field>
        <Checkbox name="isActive" label="Active" defaultChecked={row?.isActive ?? true} />
      </ActionForm>
    </div>
  );
}
