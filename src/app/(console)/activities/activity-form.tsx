import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Field, Select } from "@/components/ui";
import { ACTIVITY_STATUSES, TASK_STATUS_LABEL } from "@/lib/activities";
import type { TaskFieldValues } from "@/components/task-field-inputs";
import { TaskLayoutFields } from "@/components/task-layout-fields";
import type { TaskLayoutShape } from "@/lib/tasks/layout";

type Option = { value: string; label: string };

/**
 * The activity fields, in the default task layout's sections (Setup > Task layouts), with the
 * status after them. With `cancelHref` it is a full form page (side-labelled fields and a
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
  layout,
}: {
  /** The default task layout: which fields show, in which sections. */
  layout: TaskLayoutShape;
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
      <div className={cancelHref ? "grid gap-x-8 gap-y-3 lg:grid-cols-2" : "grid gap-4 sm:grid-cols-2"}>
        {/* Hidden fields are not sent, so saving keeps their values. */}
        <TaskLayoutFields layout={layout} variant="work" mode="edit" values={values} technicians={technicians} priorities={priorities} taskTypes={taskTypes} groups={groups} defs={[]} />
        <FieldError name="ownerId" />
        <FieldError name="groupId" />
        {showStatus ? (
          <Field label="Status" name="status">
            <Select name="status" defaultValue={values.status ?? "OPEN"} options={ACTIVITY_STATUSES.map((s) => ({ value: s, label: TASK_STATUS_LABEL[s] }))} />
            <FieldError name="status" />
          </Field>
        ) : null}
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
