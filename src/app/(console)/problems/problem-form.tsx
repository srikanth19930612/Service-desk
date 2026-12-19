import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { toLocalInput } from "@/lib/local-time";
import { InvolvedFields } from "@/components/involved-fields";
import { AssignmentFields, CategoryFields } from "@/components/itsm-fields";
import { FormAttachments, type FormFile } from "@/components/form-attachments";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import type { Involved } from "@/lib/involved";
import type { ProblemOptions } from "@/lib/problems/options";
import { PROBLEM_STATUS_LABEL, PROBLEM_STATUSES } from "@/lib/problems/labels";

type Values = Record<string, unknown>;

const local = (d?: Date | null) => toLocalInput(d);
// Two columns of side-labelled fields, as on the reference's forms.
const grid = "grid grid-cols-1 gap-x-8 gap-y-3 lg:grid-cols-2";

export function ProblemForm({
  action,
  options,
  values: raw,
  dueAt,
  reportedBy,
  canAssign,
  submitLabel,
  cancelHref,
  additional,
  templateId,
  involved,
  files,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  options: ProblemOptions;
  values: Values;
  dueAt?: Date | null;
  reportedBy: { id: string; name: string; email: string } | null;
  canAssign: boolean;
  submitLabel: string;
  /** Where Cancel goes: the list for a new problem, the record for an existing one. */
  cancelHref: string;
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
  /** New problems only: the template it starts from (its tasks are added on create). */
  templateId?: string;
  /** The assets and CIs involved: the choices and what is linked now. */
  involved?: Involved;
  /** Phase 194: an existing problem's files, each to tick for removal (none on a new problem). */
  files?: FormFile[];
}) {
  // Only string fields feed the inputs; dates and relations are passed separately.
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
      <div className="space-y-3">
        <Field label="Title" name="title">
          <Input name="title" defaultValue={values.title ?? ""} maxLength={250} />
          <FieldError name="title" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" rows={6} defaultValue={values.description ?? ""} />
        </Field>
      </div>
      <div className={grid}>
        <div className="field">
          <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">Reported by</span>
          <div className="field-control min-w-0">
            <UserPicker name="reportedById" initial={reportedBy} label="Reported by" />
          </div>
        </div>
        {sel("siteId", "Site", options.site)}
        <Field label="Status" name="status">
          <Select
            name="status"
            options={PROBLEM_STATUSES.map((s) => ({ value: s, label: PROBLEM_STATUS_LABEL[s].label }))}
            defaultValue={values.status ?? "OPEN"}
          />
          <FieldError name="status" />
        </Field>
        {sel("impactId", "Impact", options.impact)}
        {sel("urgencyId", "Urgency", options.urgency)}
        {sel("priorityId", "Priority", options.priority)}
        {canAssign ? (
          <AssignmentFields options={options} values={values} />
        ) : (
          <>
            <input type="hidden" name="groupId" value={values.groupId ?? ""} />
            <input type="hidden" name="technicianId" value={values.technicianId ?? ""} />
          </>
        )}
        <Field label="Due by" name="dueAt">
          <Input name="dueAt" type="datetime-local" defaultValue={local(dueAt)} />
          <FieldError name="dueAt" />
        </Field>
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
