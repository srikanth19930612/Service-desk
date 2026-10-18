import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { ACTIVITY_STATUSES, TASK_STATUS_LABEL } from "@/lib/activities";
import { toLocalInput } from "@/lib/local-time";

type Option = { value: string; label: string };

export function ActivityForm({
  action,
  values,
  technicians,
  groups,
  submitLabel,
  showStatus,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  values: { title?: string; description?: string | null; ownerId?: string | null; groupId?: string | null; dueAt?: Date | null; status?: string };
  technicians: Option[];
  groups: Option[];
  submitLabel: string;
  showStatus: boolean;
}) {
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-3xl space-y-4">
      <Field label="Title" name="title">
        <Input name="title" defaultValue={values.title ?? ""} maxLength={250} />
        <FieldError name="title" />
      </Field>
      <Field label="Description" name="description">
        <Textarea name="description" rows={4} defaultValue={values.description ?? ""} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Owner" name="ownerId">
          <Select name="ownerId" placeholder="— Nobody yet —" defaultValue={values.ownerId ?? ""} options={technicians} />
          <FieldError name="ownerId" />
        </Field>
        <Field label="Group" name="groupId" hint="Members of the group can update it too.">
          <Select name="groupId" placeholder="— None —" defaultValue={values.groupId ?? ""} options={groups} />
          <FieldError name="groupId" />
        </Field>
        <Field label="Due" name="dueAt">
          <Input name="dueAt" type="datetime-local" defaultValue={toLocalInput(values.dueAt)} />
          <FieldError name="dueAt" />
        </Field>
        {showStatus ? (
          <Field label="Status" name="status">
            <Select name="status" defaultValue={values.status ?? "OPEN"} options={ACTIVITY_STATUSES.map((s) => ({ value: s, label: TASK_STATUS_LABEL[s] }))} />
          </Field>
        ) : null}
      </div>
    </ActionForm>
  );
}
