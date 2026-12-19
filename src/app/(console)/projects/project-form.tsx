import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormAttachments, type FormFile } from "@/components/form-attachments";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";

const day = (d?: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : "");
// Two columns of side-labelled fields, as on the reference's forms.
const grid = "grid grid-cols-1 gap-x-8 gap-y-3 lg:grid-cols-2";

export function ProjectForm({
  action,
  values,
  owner,
  submitLabel,
  cancelHref,
  templateId,
  additional,
  types = [],
  statuses,
  lists,
  requester,
  effortFromTasks = false,
  files,
}: {
  /** Phase 194: an existing project's files, each to tick for removal (none on a new project). */
  files?: FormFile[];
  /** The project adds up its estimated hours from its tasks (Settings tab): the field is read-only. */
  effortFromTasks?: boolean;
  /** Active project types. */
  types?: { value: string; label: string }[];
  /** Project statuses (Setup > Project management > Project statuses). */
  statuses: { value: string; label: string }[];
  /** Priorities, departments and sites to choose from. */
  lists?: { priority: { value: string; label: string }[]; department: { value: string; label: string }[]; site: { value: string; label: string }[] };
  requester?: { id: string; name: string; email: string } | null;
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
  action: Parameters<typeof ActionForm>[0]["action"];
  values: Record<string, unknown>;
  owner: { id: string; name: string; email: string } | null;
  submitLabel: string;
  /** Where Cancel goes: the list for a new project, the record for an existing one. */
  cancelHref: string;
  /** New projects only: the template it starts from. */
  templateId?: string;
}) {
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : String(values[k]));
  const picker = (label: string, name: string, initial: { id: string; name: string; email: string } | null) => (
    <div className="field">
      <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">{label}</span>
      <div className="field-control min-w-0">
        <UserPicker name={name} initial={initial} label={label} />
      </div>
    </div>
  );
  return (
    <ActionForm action={action} className="sd-form space-y-6" hideSubmit hideMessages>
      {templateId ? <input type="hidden" name="templateId" value={templateId} /> : null}
      <div className={grid}>
        <Field label="Title" name="title">
          <Input name="title" defaultValue={v("title")} />
          <FieldError name="title" />
        </Field>
        <Field label="Type" name="typeId">
          <Select name="typeId" options={types} placeholder="— None —" defaultValue={v("typeId")} />
        </Field>
        <Field label="Project code" name="code">
          <Input name="code" defaultValue={v("code")} maxLength={60} />
        </Field>
        <Field label="Priority" name="priorityId">
          <Select name="priorityId" options={lists?.priority ?? []} placeholder="— None —" defaultValue={v("priorityId")} />
        </Field>
        <Field label="Status" name="statusId">
          <Select name="statusId" options={statuses} defaultValue={v("statusId") || statuses[0]?.value} />
          <FieldError name="statusId" />
        </Field>
        {picker("Project manager", "ownerId", owner)}
        {picker("Project requester", "requesterId", requester ?? null)}
        <Field label="Department" name="departmentId">
          <Select name="departmentId" options={lists?.department ?? []} placeholder="— None —" defaultValue={v("departmentId")} />
        </Field>
        <Field label="Site" name="siteId">
          <Select name="siteId" options={lists?.site ?? []} placeholder="— None —" defaultValue={v("siteId")} />
        </Field>
        <Field label="Estimated cost" name="estimatedCost">
          <Input name="estimatedCost" inputMode="decimal" defaultValue={v("estimatedCost")} />
          <FieldError name="estimatedCost" />
        </Field>
        <Field label="Starts" name="startDate">
          <Input name="startDate" type="date" defaultValue={day(values.startDate)} />
        </Field>
        <Field label="Ends" name="endDate">
          <Input name="endDate" type="date" defaultValue={day(values.endDate)} />
          <FieldError name="endDate" />
        </Field>
        {effortFromTasks ? (
          <Field label="Estimated hours" name="estimatedHours" hint="Added up from the tasks, as the project's settings say.">
            <Input id="estimatedHours" type="number" readOnly defaultValue={v("estimatedHours")} />
          </Field>
        ) : (
          <Field label="Estimated hours" name="estimatedHours">
            <Input name="estimatedHours" type="number" min={0} defaultValue={v("estimatedHours")} />
          </Field>
        )}
        <Field label="% completed" name="percentComplete" hint="Your own figure; task progress is shown beside it.">
          <Input name="percentComplete" type="number" min={0} max={100} defaultValue={v("percentComplete")} />
          <FieldError name="percentComplete" />
        </Field>
        <Field label="Projected end" name="projectedEnd">
          <Input name="projectedEnd" type="date" defaultValue={day(values.projectedEnd)} />
          <FieldError name="projectedEnd" />
        </Field>
      </div>
      <Field label="Description" name="description">
        <Textarea name="description" rows={4} defaultValue={v("description")} />
      </Field>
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
