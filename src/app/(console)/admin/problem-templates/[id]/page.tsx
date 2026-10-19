import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadProblemOptions } from "@/lib/problems/options";
import { templateDefaults, templateTasks, type TemplateField } from "@/lib/problems/templates";
import { deleteProblemTemplate, saveProblemTemplate } from "../actions";

export default async function ProblemTemplateEdit({ params }: PageProps<"/admin/problem-templates/[id]">) {
  await requireAdmin("admin.templates");
  const { id } = await params;
  const isNew = id === "new";
  const [row, options, cycles] = await Promise.all([
    isNew ? null : db.problemTemplate.findUnique({ where: { id } }),
    loadProblemOptions(),
    db.problemLifeCycle.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!isNew && !row) notFound();
  const d = templateDefaults(row?.defaults);
  const pick = (key: TemplateField, label: string, opts: { value: string; label: string }[]) => (
    <Field label={label} name={`d_${key}`}>
      <Select name={`d_${key}`} placeholder="— None —" defaultValue={d[key] ?? ""} options={opts} />
    </Field>
  );
  return (
    <div>
      <PageHeader back={{ href: "/admin/problem-templates", label: "Problem templates" }}
        title={isNew ? "New problem template" : row!.name}
        actions={
          !isNew ? <ConfirmButton action={deleteProblemTemplate.bind(null, id)} label="Delete" variant="danger" confirm="Delete this template? Problems made from it keep their values." /> : null
        }
      />
      <ActionForm action={saveProblemTemplate.bind(null, isNew ? null : id)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Template name" name="name">
            <Input name="name" defaultValue={row?.name} maxLength={120} />
            <FieldError name="name" />
          </Field>
          <Field label="About this template" name="description" hint="Shown when someone picks the template.">
            <Input name="description" defaultValue={row?.description ?? ""} maxLength={500} />
          </Field>
        </div>
        <fieldset className="min-w-0 space-y-4 rounded-md border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium text-slate-700">Starting values</legend>
          <Field label="Problem title" name="d_title">
            <Input name="d_title" defaultValue={d.title ?? ""} maxLength={250} />
          </Field>
          <Field label="Problem description" name="d_description">
            <Textarea name="d_description" rows={4} defaultValue={d.description ?? ""} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {pick("priorityId", "Priority", options.priority)}
            {pick("impactId", "Impact", options.impact)}
            {pick("urgencyId", "Urgency", options.urgency)}
            {pick("categoryId", "Category", options.category)}
            {pick("groupId", "Group", options.group)}
            <Field label="Services affected" name="d_servicesAffected">
              <Input name="d_servicesAffected" defaultValue={d.servicesAffected ?? ""} maxLength={2000} />
            </Field>
          </div>
        </fieldset>
        <Field label="Tasks" name="tasks" hint="One task title per line. Added to the problem when it is created.">
          <Textarea name="tasks" rows={6} defaultValue={templateTasks(row?.tasks).map((t) => t.title).join("\n")} />
        </Field>
        <div className="flex items-end gap-6">
          <Field label="Order" name="sortOrder">
            <Input name="sortOrder" type="number" min={0} defaultValue={row?.sortOrder ?? 0} className="w-28" />
          </Field>
          <Field label="Life cycle" name="lifeCycleId" hint="Problems made from this template may only make the status moves it allows.">
            <Select name="lifeCycleId" options={cycles.map((c) => ({ value: c.id, label: c.name }))} placeholder="— None (any status change) —" defaultValue={row?.lifeCycleId ?? ""} />
          </Field>
          <Checkbox name="isActive" label="Active" defaultChecked={row?.isActive ?? true} />
        </div>
      </ActionForm>
    </div>
  );
}
