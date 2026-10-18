import { ActionForm, FieldError } from "@/components/action-form";
import { toLocalInput } from "@/lib/local-time";
import { AssignmentFields, CategoryFields } from "@/components/itsm-fields";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import type { ProblemOptions } from "@/lib/problems/options";
import { PROBLEM_STATUS_LABEL, PROBLEM_STATUSES } from "@/lib/problems/labels";

type Values = Record<string, unknown>;

const local = (d?: Date | null) => toLocalInput(d);

export function ProblemForm({
  action,
  options,
  values: raw,
  dueAt,
  reportedBy,
  canAssign,
  submitLabel,
  additional,
  templateId,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  options: ProblemOptions;
  values: Values;
  dueAt?: Date | null;
  reportedBy: { id: string; name: string; email: string } | null;
  canAssign: boolean;
  submitLabel: string;
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
  /** New problems only: the template it starts from (its tasks are added on create). */
  templateId?: string;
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
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-4xl space-y-5">
      {templateId ? <input type="hidden" name="templateId" value={templateId} /> : null}
      <Field label="Title" name="title">
        <Input name="title" defaultValue={values.title ?? ""} maxLength={250} />
        <FieldError name="title" />
      </Field>
      <Field label="Description" name="description">
        <Textarea name="description" rows={6} defaultValue={values.description ?? ""} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <span className="block text-sm font-medium text-slate-700">Reported by</span>
          <UserPicker name="reportedById" initial={reportedBy} label="Reported by" />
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
      {additional}
    </ActionForm>
  );
}
