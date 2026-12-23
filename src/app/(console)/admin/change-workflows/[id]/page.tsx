import { notFound } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { describeFlow, FLOW_FIELDS, flowUnreadable, parseFlow, targetLabel } from "@/lib/changes/flow";
import { flowRoleOptions, flowStatuses } from "@/lib/changes/flow-lines";
import { CHANGE_STAGE_LABEL, CHANGE_STAGES } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { RULE_LABEL } from "@/lib/approval-rule";
import { saveWorkflow, saveWorkflowFlow } from "../../change-admin/actions";

export default async function WorkflowEdit({ params, searchParams }: PageProps<"/admin/change-workflows/[id]">) {
  await requireAdmin("admin.helpdesk");
  const { id } = await params;
  const isNew = id === "new";
  const wf = isNew ? null : await db.changeWorkflow.findUnique({ where: { id }, include: { changeTypes: { where: { isActive: true }, orderBy: { name: "asc" }, select: { name: true } } } });
  if (!isNew && !wf) notFound();
  const stages = wf?.stages ?? CHANGE_STAGES.map((s) => s.key);
  // Phase 404: the workflow's own statuses, conditions and steps, when it has them.
  const flow = parseFlow(wf?.flow);
  const [statuses, roles] = flow ? await Promise.all([flowStatuses(), flowRoleOptions()]) : [[], []];
  const lines = flow && wf ? describeFlow(flow, wf.stages, statuses, Object.fromEntries(roles.map((r) => [r.value, r.label]))) : [];
  const nameOf = (statusId: string) => {
    const s = statuses.find((x) => x.id === statusId);
    return s ? `${CHANGE_STAGE_LABEL[s.stage] ?? s.stage}: ${s.name}` : "a removed status";
  };

  return (
    <div>
      <PageHeader back={{ href: "/admin/change-workflows", label: "Change workflows" }} title={isNew ? "New workflow" : `Edit ${wf!.name}`} />
      {(await searchParams).added === "1" && wf ? (
        <p role="status" className="mb-4 max-w-2xl rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-900">
          The workflow was added with its statuses.{" "}
          {wf.changeTypes.length ? `New changes of type ${wf.changeTypes.map((t) => t.name).join(", ")} follow it.` : "No change type uses it yet: pick it for one under Change types, or let change approvers choose it on a change."}
        </p>
      ) : null}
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

      {wf && flowUnreadable(wf.flow) ? (
        <p role="alert" className="mt-6 max-w-2xl rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          The steps saved with this workflow cannot be read, so its changes move through the stages in their plain order.
        </p>
      ) : null}
      {wf && flow ? (
        <Card className="mt-6 max-w-3xl space-y-4 p-5">
          <div>
            <h2 className="font-semibold text-slate-900">Statuses and steps</h2>
            <p className="mt-1 text-sm text-slate-600">
              Changes on this workflow are offered only its own statuses, and move on by them. Rename a status, or choose who it mails, under Change statuses.
            </p>
          </div>
          <ul aria-label="Steps of this workflow" className="space-y-1 text-sm text-slate-700">
            {lines.map((l) => (
              <li key={l.key}>
                <span className="font-medium text-slate-900">{l.when}</span>: {l.then}
              </li>
            ))}
          </ul>
          <ActionForm action={saveWorkflowFlow.bind(null, wf.id)} submitLabel="Save steps" className="space-y-5 border-t border-slate-200 pt-4">
            {flow.conditions.map((c) => (
              <fieldset key={c.statusId} className="space-y-2">
                <legend className="text-sm font-medium text-slate-900">Before {nameOf(c.statusId)}</legend>
                <Field label="Asked as" name={`condition.${c.statusId}.name`}>
                  <Input name={`condition.${c.statusId}.name`} defaultValue={c.name} />
                </Field>
                <p className="text-xs text-slate-500">The change must have these filled in:</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {FLOW_FIELDS.map((f) => (
                    <Checkbox key={f.key} name={`condition.${c.statusId}.fields`} value={f.key} label={f.label} defaultChecked={c.fields.includes(f.key)} />
                  ))}
                </div>
              </fieldset>
            ))}
            {flow.steps.map((s) =>
              s.kind === "move" ? (
                <Field key={s.id} label={`${nameOf(s.from)} to ${targetLabel(s.to, statuses)}`} name={`step.${s.id}.trigger`}>
                  <Select
                    name={`step.${s.id}.trigger`}
                    options={[
                      { value: "auto", label: "Moves by itself" },
                      { value: "manual", label: "Waits for someone to confirm" },
                    ]}
                    defaultValue={s.trigger}
                  />
                </Field>
              ) : (
                <fieldset key={s.id} className="space-y-2">
                  <legend className="text-sm font-medium text-slate-900">Approval at {nameOf(s.from)}</legend>
                  <p className="text-xs text-slate-500">
                    Approved: {targetLabel(s.approved, statuses)}. Rejected: {targetLabel(s.rejected, statuses)}.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Name" name={`step.${s.id}.name`}>
                      <Input name={`step.${s.id}.name`} defaultValue={s.name} />
                    </Field>
                    <Field label="Rule" name={`step.${s.id}.rule`}>
                      <Select name={`step.${s.id}.rule`} options={(["ANYONE", "EVERYONE", "FIRST_RESPONSE"] as const).map((r) => ({ value: r, label: RULE_LABEL[r] }))} defaultValue={s.rule} />
                    </Field>
                  </div>
                  <p className="text-xs text-slate-500">Asks whoever holds these roles on the change:</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {roles.map((r) => (
                      <Checkbox key={r.value} name={`step.${s.id}.roles`} value={r.value} label={r.label} defaultChecked={s.roles.includes(r.value)} />
                    ))}
                  </div>
                  <FieldError name={`step.${s.id}.roles`} />
                </fieldset>
              ),
            )}
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
