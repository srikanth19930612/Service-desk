import { ActionForm, FieldError } from "@/components/action-form";
import { toLocalInput } from "@/lib/local-time";
import { AssignmentFields, CategoryFields } from "@/components/itsm-fields";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import type { ChangeOptions } from "@/lib/changes/options";

const local = (d?: Date | null) => toLocalInput(d);

export function ChangeForm({
  action,
  options,
  values: raw,
  requester,
  canAssign,
  canChangeWorkflow,
  submitLabel,
  additional,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  options: ChangeOptions;
  values: Record<string, unknown>;
  requester: { id: string; name: string; email: string } | null;
  canAssign: boolean;
  canChangeWorkflow: boolean;
  submitLabel: string;
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
}) {
  const values = Object.fromEntries(Object.entries(raw).map(([k, x]) => [k, typeof x === "string" ? x : null])) as Record<string, string | null>;
  const date = (k: string) => local(raw[k] instanceof Date ? (raw[k] as Date) : null);
  const sel = (name: string, label: string, opts: { value: string; label: string }[], hint?: string) => (
    <Field label={label} name={name} hint={hint}>
      <Select name={name} options={opts} placeholder="— Select —" defaultValue={values[name] ?? ""} />
      <FieldError name={name} />
    </Field>
  );
  const role = (name: string, label: string) =>
    canAssign ? sel(name, label, options.technician) : <input type="hidden" name={name} value={values[name] ?? ""} />;

  return (
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-5xl space-y-6">
      <section className="space-y-4">
        <Field label="Title" name="title">
          <Input name="title" defaultValue={values.title ?? ""} maxLength={250} />
          <FieldError name="title" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" rows={5} defaultValue={values.description ?? ""} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          {sel("changeTypeId", "Change type", options.changeType)}
          {canChangeWorkflow ? (
            <Field label="Workflow" name="workflowId" hint="Empty uses the change type's default. Only approvers can choose.">
              <Select name="workflowId" options={options.workflow} placeholder="— Default for the type —" defaultValue={values.workflowId ?? ""} />
              <FieldError name="workflowId" />
            </Field>
          ) : null}
          <div>
            <span className="block text-sm font-medium text-slate-700">Requester</span>
            <UserPicker name="requesterId" initial={requester} label="Requester" />
          </div>
          {sel("impactId", "Impact", options.impact)}
          {sel("urgencyId", "Urgency", options.urgency)}
          {sel("priorityId", "Priority", options.priority)}
          {sel("riskId", "Risk", options.risk)}
          {sel("reasonId", "Reason for change", options.reason)}
          {sel("siteId", "Site", options.site)}
        </div>
        <CategoryFields options={options} values={values} />
        <Field label="Services affected" name="servicesAffected">
          <Input name="servicesAffected" defaultValue={values.servicesAffected ?? ""} />
        </Field>
        <input type="hidden" name="retrospectivePresent" value="1" />
        <Checkbox name="retrospective" label="Retrospective (the work has already been done)" defaultChecked={raw.retrospective === true} />
      </section>

      <section>
        <h2 className="mb-3 font-semibold">People</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {canAssign ? (
            <AssignmentFields options={options} values={values} technicianName="ownerId" technicianLabel="Change owner" />
          ) : (
            <>
              <input type="hidden" name="groupId" value={values.groupId ?? ""} />
              <input type="hidden" name="ownerId" value={values.ownerId ?? ""} />
            </>
          )}
          {role("managerId", "Change manager")}
          {role("implementerId", "Implementer")}
          {role("reviewerId", "Reviewer")}
          {role("lineManagerId", "Line manager")}
          {role("uatOwnerId", "UAT owner")}
          {sel("cabId", "CAB", options.cab, "Needed when the workflow has CAB evaluation.")}
        </div>
      </section>

      <section>
        <h2 className="mb-3 font-semibold">Schedule</h2>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Scheduled start" name="scheduledStart">
            <Input name="scheduledStart" type="datetime-local" defaultValue={date("scheduledStart")} />
            <FieldError name="scheduledStart" />
          </Field>
          <Field label="Scheduled end" name="scheduledEnd">
            <Input name="scheduledEnd" type="datetime-local" defaultValue={date("scheduledEnd")} />
            <FieldError name="scheduledEnd" />
          </Field>
          <Field label="Downtime start" name="downtimeStart">
            <Input name="downtimeStart" type="datetime-local" defaultValue={date("downtimeStart")} />
          </Field>
          <Field label="Downtime end" name="downtimeEnd">
            <Input name="downtimeEnd" type="datetime-local" defaultValue={date("downtimeEnd")} />
            <FieldError name="downtimeEnd" />
          </Field>
        </div>
      </section>
      {additional}
    </ActionForm>
  );
}
