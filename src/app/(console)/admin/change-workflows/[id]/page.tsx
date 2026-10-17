import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { CHANGE_STAGES } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { saveWorkflow } from "../../change-admin/actions";

export default async function WorkflowEdit({ params }: PageProps<"/admin/change-workflows/[id]">) {
  await requireAdmin("admin.helpdesk");
  const { id } = await params;
  const isNew = id === "new";
  const wf = isNew ? null : await db.changeWorkflow.findUnique({ where: { id } });
  if (!isNew && !wf) notFound();
  const stages = wf?.stages ?? CHANGE_STAGES.map((s) => s.key);

  return (
    <div>
      <Link href="/admin/change-workflows" className="text-sm text-indigo-700 hover:underline">
        ← Change workflows
      </Link>
      <PageHeader title={isNew ? "New workflow" : `Edit ${wf!.name}`} />
      <ActionForm action={saveWorkflow.bind(null, isNew ? null : id)}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={wf?.name} />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Input name="description" defaultValue={wf?.description ?? ""} />
        </Field>
        <Field label="Kind" name="kind">
          <Select
            name="kind"
            options={[
              { value: "GENERAL", label: "Normal" },
              { value: "EMERGENCY", label: "Emergency" },
              { value: "STANDARD", label: "Standard (pre-approved)" },
            ]}
            defaultValue={wf?.kind ?? "GENERAL"}
          />
        </Field>
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Stages</legend>
          <p className="text-xs text-slate-500">Submission and close are always included. Stages run in the order shown.</p>
          <div className="mt-2 space-y-1">
            {CHANGE_STAGES.map((s) => (
              <Checkbox
                key={s.key}
                name="stages"
                value={s.key}
                label={s.label}
                defaultChecked={stages.includes(s.key)}
                disabled={s.key === "submission" || s.key === "close"}
              />
            ))}
          </div>
          <FieldError name="stages" />
        </fieldset>
        <Checkbox name="isActive" label="Active" defaultChecked={wf ? wf.isActive : true} />
      </ActionForm>
    </div>
  );
}
