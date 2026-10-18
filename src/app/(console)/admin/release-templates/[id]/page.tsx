import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadReleaseOptions } from "@/lib/releases/options";
import { RELEASE_STAGES } from "@/lib/releases/stages";
import { releaseTasksAsText, releaseTemplateDefaults, releaseTemplateTasks, type ReleaseTemplateField } from "@/lib/releases/templates";
import { deleteReleaseTemplate, saveReleaseTemplate } from "../actions";

export default async function ReleaseTemplateEdit({ params }: PageProps<"/admin/release-templates/[id]">) {
  await requireAdmin("admin.helpdesk");
  const { id } = await params;
  const isNew = id === "new";
  const [row, options] = await Promise.all([isNew ? null : db.releaseTemplate.findUnique({ where: { id } }), loadReleaseOptions()]);
  if (!isNew && !row) notFound();
  const d = releaseTemplateDefaults(row?.defaults);
  const pick = (key: ReleaseTemplateField, label: string, opts: { value: string; label: string }[]) => (
    <Field label={label} name={`d_${key}`}>
      <Select name={`d_${key}`} placeholder="— None —" defaultValue={d[key] ?? ""} options={opts} />
    </Field>
  );
  const text = (key: ReleaseTemplateField, label: string, rows = 3) => (
    <Field label={label} name={`d_${key}`}>
      <Textarea name={`d_${key}`} rows={rows} defaultValue={d[key] ?? ""} />
    </Field>
  );
  return (
    <div className="max-w-4xl">
      <Link href="/admin/release-templates" className="text-sm text-indigo-700 hover:underline">
        ← Release templates
      </Link>
      <PageHeader
        title={isNew ? "New release template" : row!.name}
        actions={
          !isNew ? <ConfirmButton action={deleteReleaseTemplate.bind(null, id)} label="Delete" variant="danger" confirm="Delete this template? Releases made from it keep their details." /> : null
        }
      />
      <ActionForm action={saveReleaseTemplate.bind(null, isNew ? null : id)} className="space-y-6">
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
          <Field label="Release title" name="d_title">
            <Input name="d_title" defaultValue={d.title ?? ""} maxLength={250} />
          </Field>
          {text("description", "Release description", 4)}
          <div className="grid gap-4 sm:grid-cols-2">
            {pick("priorityId", "Priority", options.priority)}
            {pick("riskId", "Risk", options.risk)}
            {pick("siteId", "Site", options.site)}
            {pick("groupId", "Group", options.group)}
          </div>
          <Field label="Services affected" name="d_servicesAffected">
            <Input name="d_servicesAffected" defaultValue={d.servicesAffected ?? ""} maxLength={2000} />
          </Field>
          {text("rolloutPlan", "Roll-out plan")}
          {text("backoutPlan", "Back-out plan")}
        </fieldset>
        <Field
          label="Tasks"
          name="tasks"
          hint={`One per line. Start with a stage to tie a task to it, e.g. "Testing: Run the regression suite". Stages: ${RELEASE_STAGES.map((s) => s.label).join(", ")}.`}
        >
          <Textarea name="tasks" rows={6} defaultValue={releaseTasksAsText(releaseTemplateTasks(row?.tasks))} />
          <FieldError name="tasks" />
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
