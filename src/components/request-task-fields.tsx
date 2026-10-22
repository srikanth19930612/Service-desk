// The fields every request task form starts with: on the request's Tasks tab and on the
// task's own page.
import { FieldError } from "@/components/action-form";
import { Field, Input, Select } from "@/components/ui";
import { toLocalInput } from "@/lib/local-time";
import type { RequestOptions } from "@/lib/requests/options";

export type TaskRow = {
  title: string;
  description: string | null;
  ownerId: string | null;
  taskTypeId: string | null;
  dueAt: Date | null;
};

/** Title, owner, type, due date and description: the fields every task form starts with. */
export function TaskBaseFields({ options, idPrefix = "", values }: { options: RequestOptions; idPrefix?: string; values?: TaskRow }) {
  const id = (k: string) => `${idPrefix}${k}`;
  return (
    <>
      <Field label="Title" name="title" id={id("title")}>
        <Input id={id("title")} name="title" defaultValue={values?.title ?? ""} />
        <FieldError name="title" />
      </Field>
      <Field label="Owner" name="ownerId" id={id("ownerId")}>
        <Select id={id("ownerId")} name="ownerId" options={options.technician} placeholder="— None —" defaultValue={values?.ownerId ?? ""} />
      </Field>
      <Field label="Type" name="taskTypeId" id={id("taskTypeId")}>
        <Select id={id("taskTypeId")} name="taskTypeId" options={options.taskType} placeholder="— None —" defaultValue={values?.taskTypeId ?? ""} />
      </Field>
      <Field label="Due" name="dueAt" id={id("dueAt")}>
        <Input id={id("dueAt")} name="dueAt" type="datetime-local" defaultValue={values?.dueAt ? toLocalInput(values.dueAt) : ""} />
      </Field>
      <Field label="Description" name="description" id={id("description")}>
        <Input id={id("description")} name="description" defaultValue={values?.description ?? ""} />
      </Field>
    </>
  );
}

