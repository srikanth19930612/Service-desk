import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { toLocalInput } from "@/lib/local-time";
import { InvolvedFields } from "@/components/involved-fields";
import { AssignmentFields, CategoryFields } from "@/components/itsm-fields";
import { FormAttachments, type FormFile } from "@/components/form-attachments";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import { CustomRoleFields } from "@/components/custom-role-fields";
import type { customRoleHolders } from "@/lib/stage-roles";
import type { ChangeOptions } from "@/lib/changes/options";
import type { Involved } from "@/lib/involved";

const local = (d?: Date | null) => toLocalInput(d);
// Two columns of side-labelled fields under section headings, as on the reference's forms.
const grid = "grid grid-cols-1 gap-x-8 gap-y-3 lg:grid-cols-2";
const heading = "mb-3 border-b border-sd-border pb-1 text-[0.8667rem] font-semibold text-sd-title";

export function ChangeForm({
  action,
  options,
  values: raw,
  requester,
  canAssign,
  canChangeWorkflow,
  submitLabel,
  cancelHref,
  additional,
  involved,
  customRoles = [],
  files,
}: {
  /** Custom change roles (Setup > Change roles) and who holds them. */
  customRoles?: Awaited<ReturnType<typeof customRoleHolders>>;
  action: Parameters<typeof ActionForm>[0]["action"];
  options: ChangeOptions;
  values: Record<string, unknown>;
  requester: { id: string; name: string; email: string } | null;
  canAssign: boolean;
  canChangeWorkflow: boolean;
  submitLabel: string;
  /** Where Cancel goes: the list for a new change, the record for an existing one. */
  cancelHref: string;
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
  /** The assets and CIs involved: the choices and what is linked now. */
  involved?: Involved;
  /** Phase 194: an existing change's files, each to tick for removal (none on a new change). */
  files?: FormFile[];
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
    <ActionForm action={action} className="sd-form space-y-6" hideSubmit hideMessages>
      <section className="space-y-3">
        <Field label="Title" name="title">
          <Input name="title" defaultValue={values.title ?? ""} maxLength={250} />
          <FieldError name="title" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" rows={5} defaultValue={values.description ?? ""} />
        </Field>
        <div className={grid}>
          {sel("changeTypeId", "Change type", options.changeType)}
          {canChangeWorkflow ? (
            <Field label="Workflow" name="workflowId" hint="Empty uses the change type's default. Only approvers can choose.">
              <Select name="workflowId" options={options.workflow} placeholder="— Default for the type —" defaultValue={values.workflowId ?? ""} />
              <FieldError name="workflowId" />
            </Field>
          ) : null}
          <div className="field">
            <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">Requester</span>
            <div className="field-control min-w-0">
              <UserPicker name="requesterId" initial={requester} label="Requester" />
            </div>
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
        {involved ? (
          <div className={grid}>
            <InvolvedFields options={involved.options} assetIds={involved.assetIds} ciIds={involved.ciIds} keepsUnseen={involved.keepsUnseen} />
          </div>
        ) : null}
        <input type="hidden" name="retrospectivePresent" value="1" />
        <div className="field">
          <span className="field-label" aria-hidden />
          <div className="field-control min-w-0">
            <Checkbox name="retrospective" label="Retrospective (the work has already been done)" defaultChecked={raw.retrospective === true} />
          </div>
        </div>
      </section>

      <section>
        <h2 className={heading}>People</h2>
        <div className={grid}>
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
          {role("approverId", "Change approver")}
          {sel("cabId", "CAB", options.cab, "Needed when the workflow has CAB evaluation.")}
          <CustomRoleFields roles={customRoles} technicians={options.technician} canAssign={canAssign} />
        </div>
      </section>

      <section>
        <h2 className={heading}>Schedule</h2>
        <div className={grid}>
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
          {sel("downtimeTypeId", "Downtime type", options.downtimeType, "What users lose while the change is made.")}
        </div>
      </section>
      {additional}
      <FormAttachments existing={files} />
      <FormMessages />
      <FormFooter>
        <SubmitButton label={submitLabel} />
        <ButtonLink href={cancelHref} variant="secondary">
          Cancel
        </ButtonLink>
      </FormFooter>
    </ActionForm>
  );
}
