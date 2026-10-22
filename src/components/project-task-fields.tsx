// A project task's form: on the project's Tasks tab and on the task's own page.
import { ActionForm, FieldError } from "@/components/action-form";
import { TaskFieldInputs, type TaskFieldValues } from "@/components/task-field-inputs";
import { Field, Input, Select } from "@/components/ui";

export function ProjectTaskFields({
  action,
  idp,
  values,
  members,
  milestones,
  taskOpts,
  submitLabel,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  idp: string;
  values: ({ title: string; ownerId: string | null; milestoneId: string | null; startDate: Date | null; dueDate: Date | null; percent: number; estimatedHours: number | null } & TaskFieldValues) | null;
  members: { value: string; label: string }[];
  milestones: { value: string; label: string }[];
  taskOpts: { priorities: { value: string; label: string }[]; taskTypes: { value: string; label: string }[]; groups: { value: string; label: string }[] };
  submitLabel: string;
}) {
  const d = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : "");
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="grid gap-3 sm:grid-cols-4">
      <Field label="Task" name="title" id={`${idp}title`}>
        <Input name="title" id={`${idp}title`} defaultValue={values?.title ?? ""} />
        <FieldError name="title" />
      </Field>
      <Field label="Owner" name="ownerId" id={`${idp}owner`}>
        <Select name="ownerId" id={`${idp}owner`} options={members} placeholder="— Nobody —" defaultValue={values?.ownerId ?? ""} />
      </Field>
      <Field label="Milestone" name="milestoneId" id={`${idp}ms`}>
        <Select name="milestoneId" id={`${idp}ms`} options={milestones} placeholder="— None —" defaultValue={values?.milestoneId ?? ""} />
      </Field>
      <Field label="Done (%)" name="percent" id={`${idp}pct`}>
        <Input name="percent" id={`${idp}pct`} type="number" min={0} max={100} defaultValue={values?.percent ?? 0} />
        <FieldError name="percent" />
      </Field>
      <Field label="Starts" name="startDate" id={`${idp}start`}>
        <Input name="startDate" id={`${idp}start`} type="date" defaultValue={d(values?.startDate)} />
      </Field>
      <Field label="Due" name="dueDate" id={`${idp}due`}>
        <Input name="dueDate" id={`${idp}due`} type="date" defaultValue={d(values?.dueDate)} />
        <FieldError name="dueDate" />
      </Field>
      <Field label="Estimated hours" name="estimatedHours" id={`${idp}est`}>
        <Input name="estimatedHours" id={`${idp}est`} type="number" min={0} defaultValue={values?.estimatedHours ?? ""} />
      </Field>
      <details className="sm:col-span-4">
        <summary className="cursor-pointer text-[0.8667rem] font-medium text-indigo-700">More details (priority, type, group, actual dates, cost)</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <TaskFieldInputs idPrefix={idp} values={values ?? {}} priorities={taskOpts.priorities} taskTypes={taskOpts.taskTypes} groups={taskOpts.groups} showSchedule={false} showPercent={false} showEffort={false} />
        </div>
      </details>
    </ActionForm>
  );
}
