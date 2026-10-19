import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { ACTIVITY_STATUSES, TASK_STATUS_LABEL } from "@/lib/activities";
import { TaskFieldInputs, type TaskFieldValues } from "@/components/task-field-inputs";
import { toLocalInput } from "@/lib/local-time";

type Option = { value: string; label: string };

/**
 * The activity fields. With `cancelHref` it is a full form page (side-labelled fields and a
 * footer with the buttons); without it, the inline card form on the activity page.
 */
export function ActivityForm({
  action,
  values,
  technicians,
  groups,
  submitLabel,
  cancelHref,
  showStatus,
  priorities = [],
  taskTypes = [],
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  values: { title?: string; description?: string | null; ownerId?: string | null; groupId?: string | null; dueAt?: Date | null; status?: string } & TaskFieldValues;
  technicians: Option[];
  groups: Option[];
  priorities?: Option[];
  taskTypes?: Option[];
  submitLabel: string;
  /** Where Cancel goes; given on the New page only. */
  cancelHref?: string;
  showStatus: boolean;
}) {
  const fields = (
    <>
      <Field label="Title" name="title">
        <Input name="title" defaultValue={values.title ?? ""} maxLength={250} />
        <FieldError name="title" />
      </Field>
      <Field label="Description" name="description">
        <Textarea name="description" rows={4} defaultValue={values.description ?? ""} />
      </Field>
      <div className={cancelHref ? "grid gap-x-8 gap-y-3 lg:grid-cols-2" : "grid gap-4 sm:grid-cols-2"}>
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
            <FieldError name="status" />
          </Field>
        ) : null}
        <TaskFieldInputs values={values} priorities={priorities} taskTypes={taskTypes} />
      </div>
    </>
  );
  if (!cancelHref) {
    return (
      <ActionForm action={action} submitLabel={submitLabel} className="max-w-3xl space-y-4">
        {fields}
      </ActionForm>
    );
  }
  return (
    <ActionForm action={action} className="sd-form space-y-6" hideSubmit hideMessages>
      <div className="space-y-3">{fields}</div>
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
