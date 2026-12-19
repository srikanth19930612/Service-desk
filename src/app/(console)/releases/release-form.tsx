import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { toLocalInput } from "@/lib/local-time";
import { InvolvedFields } from "@/components/involved-fields";
import { CategoryFields } from "@/components/itsm-fields";
import { FormAttachments, type FormFile } from "@/components/form-attachments";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import type { Involved } from "@/lib/involved";
import type { ReleaseOptions } from "@/lib/releases/options";
import { RELEASE_ROLES } from "@/lib/releases/stages";
import { CustomRoleFields } from "@/components/custom-role-fields";
import type { customRoleHolders } from "@/lib/stage-roles";

const local = (d?: Date | null) => toLocalInput(d);
// Two columns of side-labelled fields under section headings, as on the reference's forms.
const grid = "grid grid-cols-1 gap-x-8 gap-y-3 lg:grid-cols-2";
const heading = "mb-3 border-b border-sd-border pb-1 text-[0.8667rem] font-semibold text-sd-title";

export function ReleaseForm({
  action,
  options,
  values: raw,
  requester,
  canAssign,
  submitLabel,
  cancelHref,
  additional,
  templateId,
  involved,
  customRoles = [],
  files,
}: {
  /** Custom release roles (Setup > Release roles) and who holds them. */
  customRoles?: Awaited<ReturnType<typeof customRoleHolders>>;
  action: Parameters<typeof ActionForm>[0]["action"];
  options: ReleaseOptions;
  values: Record<string, unknown>;
  requester: { id: string; name: string; email: string } | null;
  canAssign: boolean;
  submitLabel: string;
  /** Where Cancel goes: the list for a new release, the record for an existing one. */
  cancelHref: string;
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
  /** New releases only: the template it starts from (its tasks are added on create). */
  templateId?: string;
  /** The assets and CIs involved: the choices and what is linked now. */
  involved?: Involved;
  /** Phase 194: an existing release's files, each to tick for removal (none on a new release). */
  files?: FormFile[];
}) {
  const values = Object.fromEntries(Object.entries(raw).map(([k, x]) => [k, typeof x === "string" ? x : null])) as Record<string, string | null>;
  const sel = (name: string, label: string, opts: { value: string; label: string }[]) => (
    <Field label={label} name={name}>
      <Select name={name} options={opts} placeholder="— Select —" defaultValue={values[name] ?? ""} />
      <FieldError name={name} />
    </Field>
  );
  return (
    <ActionForm action={action} className="sd-form space-y-6" hideSubmit hideMessages>
      {templateId ? <input type="hidden" name="templateId" value={templateId} /> : null}
      <section className="space-y-3">
        <Field label="Title" name="title">
          <Input name="title" defaultValue={values.title ?? ""} maxLength={250} />
          <FieldError name="title" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" rows={5} defaultValue={values.description ?? ""} />
        </Field>
        <div className={grid}>
          <div className="field">
            <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">Requester</span>
            <div className="field-control min-w-0">
              <UserPicker name="requesterId" initial={requester} label="Requester" />
            </div>
          </div>
          {sel("typeId", "Release type", options.releaseType)}
          {sel("impactId", "Impact", options.impact)}
          {sel("urgencyId", "Urgency", options.urgency)}
          {sel("priorityId", "Priority", options.priority)}
          {sel("riskId", "Risk", options.risk)}
          {sel("reasonId", "Reason for change", options.changeReason)}
          {sel("siteId", "Site", options.site)}
          {canAssign ? sel("groupId", "Group", options.group) : <input type="hidden" name="groupId" value={values.groupId ?? ""} />}
          <Field label="Services affected" name="servicesAffected">
            <Input name="servicesAffected" defaultValue={values.servicesAffected ?? ""} />
          </Field>
        </div>
        <CategoryFields options={options} values={values} />
        {involved ? (
          <div className={grid}>
            <InvolvedFields options={involved.options} assetIds={involved.assetIds} ciIds={involved.ciIds} keepsUnseen={involved.keepsUnseen} />
          </div>
        ) : null}
      </section>
      <section>
        <h2 className={heading}>People</h2>
        <div className={grid}>
          {RELEASE_ROLES.filter((r) => r.key !== "requester").map((r) =>
            canAssign ? <div key={r.field}>{sel(r.field, r.label, options.technician)}</div> : <input key={r.field} type="hidden" name={r.field} value={values[r.field] ?? ""} />,
          )}
          <CustomRoleFields roles={customRoles} technicians={options.technician} canAssign={canAssign} />
        </div>
      </section>
      <section>
        <h2 className={heading}>Schedule</h2>
        <div className={grid}>
          <Field label="Scheduled start" name="scheduledStart">
            <Input name="scheduledStart" type="datetime-local" defaultValue={local(raw.scheduledStart as Date | null)} />
          </Field>
          <Field label="Scheduled end" name="scheduledEnd">
            <Input name="scheduledEnd" type="datetime-local" defaultValue={local(raw.scheduledEnd as Date | null)} />
            <FieldError name="scheduledEnd" />
          </Field>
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
