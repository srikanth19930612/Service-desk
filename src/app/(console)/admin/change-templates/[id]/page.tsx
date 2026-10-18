import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { loadChangeOptions } from "@/lib/changes/options";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { parseTemplateDefaults, parseTemplateTasks, tasksAsText } from "@/lib/changes/templates";
import { db } from "@/lib/db";
import { deleteChangeTemplate, saveChangeTemplate } from "../actions";

export default async function ChangeTemplateEdit({ params }: PageProps<"/admin/change-templates/[id]">) {
  await requireAdmin("admin.helpdesk");
  const { id } = await params;
  const isNew = id === "new";
  const [row, options] = await Promise.all([isNew ? null : db.changeTemplate.findUnique({ where: { id } }), loadChangeOptions()]);
  if (!isNew && !row) notFound();
  const d = parseTemplateDefaults(row?.defaults);
  const sel = (key: string, label: string, opts: { value: string; label: string }[]) => (
    <Field label={label} name={`default_${key}`}>
      <Select name={`default_${key}`} options={opts} placeholder="— None —" defaultValue={d[key as keyof typeof d] ?? ""} />
    </Field>
  );
  const text = (key: string, label: string, rows = 3) => (
    <Field label={label} name={`default_${key}`}>
      <Textarea name={`default_${key}`} rows={rows} defaultValue={d[key as keyof typeof d] ?? ""} />
    </Field>
  );

  return (
    <div className="max-w-4xl">
      <Link href="/admin/change-templates" className="text-sm text-indigo-700 hover:underline">
        ← Change templates
      </Link>
      <PageHeader
        title={isNew ? "New change template" : row!.name}
        actions={!isNew ? <ConfirmButton action={deleteChangeTemplate.bind(null, id)} label="Delete" variant="danger" confirm="Delete this template? Changes made from it keep their details." /> : null}
      />
      <ActionForm action={saveChangeTemplate.bind(null, isNew ? null : id)} className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={row?.name} maxLength={120} />
            <FieldError name="name" />
          </Field>
          <Field label="Order" name="sortOrder">
            <Input name="sortOrder" type="number" min={0} defaultValue={row?.sortOrder ?? 0} className="w-28" />
          </Field>
          <Field label="Change type" name="changeTypeId">
            <Select name="changeTypeId" options={options.changeType} placeholder="— None —" defaultValue={row?.changeTypeId ?? ""} />
          </Field>
          <Field label="Workflow" name="workflowId" hint="Empty uses the change type's default workflow.">
            <Select
              name="workflowId"
              options={options.workflow.map((w) => ({ value: w.value, label: `${w.label} (${w.stages.map((s) => CHANGE_STAGE_LABEL[s] ?? s).join(" → ")})` }))}
              placeholder="— Change type default —"
              defaultValue={row?.workflowId ?? ""}
            />
            <FieldError name="workflowId" />
          </Field>
        </div>
        <Field label="Description" name="description">
          <Textarea name="description" rows={2} defaultValue={row?.description ?? ""} />
        </Field>
        <div className="rounded-md border border-slate-200 p-3">
          <Checkbox name="preApproved" label="Pre-approved (standard change): changes from this template skip CAB evaluation" defaultChecked={row?.preApproved ?? false} />
          <p className="mt-1 text-xs text-slate-500">
            Needs a workflow without the CAB evaluation stage. Only changes created from this template get it; editing a change later never switches it to a pre-approved
            template.
          </p>
          <FieldError name="preApproved" />
        </div>

        <fieldset className="space-y-4">
          <legend className="text-sm font-semibold">Default values</legend>
          <Field label="Title" name="default_title">
            <Input name="default_title" defaultValue={d.title ?? ""} maxLength={250} />
          </Field>
          {text("description", "Description")}
          <div className="grid gap-4 sm:grid-cols-3">
            {sel("priorityId", "Priority", options.priority)}
            {sel("impactId", "Impact", options.impact)}
            {sel("urgencyId", "Urgency", options.urgency)}
            {sel("riskId", "Risk", options.risk)}
            {sel("reasonId", "Reason for change", options.reason)}
            {sel("categoryId", "Category", options.category)}
            {sel("groupId", "Group", options.group)}
            {sel("siteId", "Site", options.site)}
            {sel("cabId", "CAB", options.cab)}
          </div>
          <Field label="Services affected" name="default_servicesAffected">
            <Input name="default_servicesAffected" defaultValue={d.servicesAffected ?? ""} maxLength={2000} />
          </Field>
          {text("impactDetails", "Impact details")}
          {text("rolloutPlan", "Rollout plan", 4)}
          {text("backoutPlan", "Backout plan", 4)}
          {text("checklist", "Checklist", 4)}
        </fieldset>

        <Field label="Tasks" name="tasks" hint='One per line. Start with a stage to tie a task to it, e.g. "Implementation: Restart the print spooler".'>
          <Textarea name="tasks" rows={6} defaultValue={tasksAsText(parseTemplateTasks(row?.tasks))} />
          <FieldError name="tasks" />
        </Field>
        <Checkbox name="isActive" label="Active" defaultChecked={row?.isActive ?? true} />
      </ActionForm>
    </div>
  );
}
