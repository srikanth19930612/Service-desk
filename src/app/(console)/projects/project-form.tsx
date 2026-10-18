import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import { PROJECT_STATUS_LABEL } from "@/lib/projects/service";

const day = (d?: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : "");

export function ProjectForm({
  action,
  values,
  owner,
  submitLabel,
  templateId,
  additional,
  types = [],
  lists,
  requester,
}: {
  /** Active project types. */
  types?: { value: string; label: string }[];
  /** Priorities, departments and sites to choose from. */
  lists?: { priority: { value: string; label: string }[]; department: { value: string; label: string }[]; site: { value: string; label: string }[] };
  requester?: { id: string; name: string; email: string } | null;
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
  action: Parameters<typeof ActionForm>[0]["action"];
  values: Record<string, unknown>;
  owner: { id: string; name: string; email: string } | null;
  submitLabel: string;
  /** New projects only: the template it starts from. */
  templateId?: string;
}) {
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : String(values[k]));
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-4xl space-y-4">
      {templateId ? <input type="hidden" name="templateId" value={templateId} /> : null}
      <div className="grid gap-4 sm:grid-cols-3">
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
        <Field label="Status" name="status">
          <Select name="status" options={Object.entries(PROJECT_STATUS_LABEL).map(([value, s]) => ({ value, label: s.label }))} defaultValue={v("status") || "PLANNED"} />
        </Field>
        <div>
          <span className="block text-sm font-medium text-slate-700">Project manager</span>
          <UserPicker name="ownerId" initial={owner} label="Project manager" />
        </div>
        <div>
          <span className="block text-sm font-medium text-slate-700">Project requester</span>
          <UserPicker name="requesterId" initial={requester ?? null} label="Project requester" />
        </div>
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
        <Field label="Estimated hours" name="estimatedHours">
          <Input name="estimatedHours" type="number" min={0} defaultValue={v("estimatedHours")} />
        </Field>
      </div>
      <Field label="Description" name="description">
        <Textarea name="description" rows={4} defaultValue={v("description")} />
      </Field>
      {additional}
    </ActionForm>
  );
}
