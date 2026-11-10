import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { deleteChecklistTemplate, deleteTaskTemplate, saveChecklistTemplate, saveTaskTemplate } from "../actions";
import { TaskFieldInputs } from "@/components/task-field-inputs";
import { TASK_TEMPLATE_MODULE_LABEL, TASK_TEMPLATE_MODULES } from "@/lib/tasks/fields";
import { INPUT_LABELS, MAX_CHECKLIST_ITEMS } from "@/lib/checklist-items";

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
    const [row, library] = await Promise.all([
      isNew ? null : db.checklistTemplate.findUnique({ where: { id }, include: { entries: { orderBy: { sortOrder: "asc" }, include: { item: true } } } }),
      db.checklistItemDef.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, inputType: true } }),
    ]);
    if (!isNew && !row) notFound();
    const inUse = new Set(row?.entries.map((e) => e.itemId) ?? []);
    const others = library.filter((i) => !inUse.has(i.id));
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
          <Field label="Items" name="items" hint={`One per line, up to ${MAX_CHECKLIST_ITEMS}. A line names an item of the library; a new name adds one there.`}>
            <Textarea name="items" rows={10} defaultValue={row?.entries.map((e) => e.item.name).join("\n") ?? ""} />
            <FieldError name="items" />
          </Field>
          {row?.entries.some((e) => e.item.inputType !== "NONE") ? (
            <ul aria-label="Inputs asked for" className="mb-3 space-y-0.5 text-xs text-slate-600">
              {row.entries
                .filter((e) => e.item.inputType !== "NONE")
                .map((e) => (
                  <li key={e.itemId}>
                    {e.item.name}: {INPUT_LABELS[e.item.inputType].toLowerCase()}
                    {e.item.options.length ? ` (${e.item.options.join(", ")})` : ""}
                  </li>
                ))}
            </ul>
          ) : null}
          {others.length ? (
            <details className="mb-3 rounded border border-slate-200 p-3">
              <summary className="cursor-pointer text-sm font-medium text-indigo-700">Add existing items</summary>
              <div className="mt-2 grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">
                {others.map((i) => (
                  <label key={i.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="addItem" value={i.id} />
                    {i.name}
                    {i.inputType !== "NONE" ? <span className="text-xs text-slate-500">({INPUT_LABELS[i.inputType].toLowerCase()})</span> : null}
                  </label>
                ))}
              </div>
            </details>
          ) : null}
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

  const [row, types, groups, priorities, layouts] = await Promise.all([
    isNew ? null : db.taskTemplate.findUnique({ where: { id } }),
    db.taskType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.priority.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.taskLayout.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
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
          <Field label="Task layout" name="layoutId" hint="How the form of a task added from this template is arranged (Setup > Task layouts).">
            <Select name="layoutId" placeholder="— The default layout —" defaultValue={row?.layoutId ?? ""} options={layouts.map((l) => ({ value: l.id, label: l.name }))} />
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
