// A task form's fields in its task layout's sections (src/lib/tasks/layout.ts). Request tasks
// and the tasks of problems, changes and releases keep their own words for a few fields.
import type { ReactNode } from "react";
import { FieldError } from "@/components/action-form";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { SharedTaskField, type SharedTaskFieldKey, type TaskFieldValues } from "@/components/task-field-inputs";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { toLocalInput } from "@/lib/local-time";
import type { CustomFieldDef } from "@/lib/requests/custom-fields";
import type { TaskFieldKey, TaskLayoutShape } from "@/lib/tasks/layout";

type Opt = { value: string; label: string };
export type TaskLayoutValues = TaskFieldValues & { title?: string; ownerId?: string | null; dueAt?: Date | null; description?: string | null; customFields?: unknown };

/** "request": Type and a one-line Description; "work": Task type and Details as a text box. */
export type TaskFormVariant = "request" | "work";

export function TaskLayoutFields({
  layout,
  variant,
  mode,
  values,
  technicians,
  priorities,
  taskTypes,
  groups,
  defs,
  idPrefix = "",
}: {
  layout: TaskLayoutShape;
  variant: TaskFormVariant;
  /** The add form folds every section after the first under "More details". */
  mode: "add" | "edit";
  values?: TaskLayoutValues;
  technicians: Opt[];
  priorities: Opt[];
  taskTypes: Opt[];
  groups: Opt[];
  defs: CustomFieldDef[];
  idPrefix?: string;
}) {
  const v = values ?? {};
  const id = (k: string) => `${idPrefix}${k}`;
  const field = (k: TaskFieldKey): ReactNode => {
    switch (k) {
      case "title":
        return (
          <Field key={k} label="Title" name="title" id={id("title")}>
            <Input id={id("title")} name="title" defaultValue={v.title ?? ""} />
            <FieldError name="title" />
          </Field>
        );
      case "ownerId":
        return (
          <Field key={k} label="Owner" name="ownerId" id={id("ownerId")}>
            <Select id={id("ownerId")} name="ownerId" options={technicians} placeholder={variant === "work" ? "— Nobody —" : "— None —"} defaultValue={v.ownerId ?? ""} />
          </Field>
        );
      case "taskTypeId":
        return variant === "request" ? (
          <Field key={k} label="Type" name="taskTypeId" id={id("taskTypeId")}>
            <Select id={id("taskTypeId")} name="taskTypeId" options={taskTypes} placeholder="— None —" defaultValue={v.taskTypeId ?? ""} />
          </Field>
        ) : (
          <SharedTaskField key={k} field="taskTypeId" values={v} priorities={priorities} taskTypes={taskTypes} idPrefix={idPrefix} />
        );
      case "dueAt":
        return (
          <Field key={k} label="Due" name="dueAt" id={id("dueAt")}>
            <Input id={id("dueAt")} name="dueAt" type="datetime-local" defaultValue={v.dueAt ? toLocalInput(v.dueAt) : ""} />
            <FieldError name="dueAt" />
          </Field>
        );
      case "description":
        return variant === "request" ? (
          <Field key={k} label="Description" name="description" id={id("description")}>
            <Input id={id("description")} name="description" defaultValue={v.description ?? ""} />
          </Field>
        ) : (
          <Field key={k} label="Details" name="description" id={id("description")}>
            <Textarea name="description" id={id("description")} rows={2} defaultValue={v.description ?? ""} />
          </Field>
        );
      case "additional":
        return defs.length ? (
          <div key={k} className="sm:col-span-2">
            <RecordFieldInputs defs={defs} values={v.customFields ?? {}} idPrefix={idPrefix} />
          </div>
        ) : null;
      default:
        return <SharedTaskField key={k} field={k as SharedTaskFieldKey} values={v} priorities={priorities} taskTypes={taskTypes} groups={groups} idPrefix={idPrefix} />;
    }
  };
  const heading = (title: string, i: number) =>
    title ? (
      <h3 key={`h${i}`} className="text-[0.8667rem] font-semibold text-sd-title sm:col-span-2">
        {title}
      </h3>
    ) : null;
  const sections = layout.sections.filter((s) => s.fields.length);

  if (mode === "edit") return <>{sections.flatMap((s, i) => [heading(s.title, i), ...s.fields.map(field)])}</>;

  // The add form: the first section in view, the others under "More details", the additional
  // fields (wherever they are placed) after them, as the form always was.
  const [first, ...rest] = sections;
  const later = rest.map((s) => ({ ...s, fields: s.fields.filter((f) => f !== "additional") })).filter((s) => s.fields.length);
  const hasAdditional = rest.some((s) => s.fields.includes("additional"));
  return (
    <>
      {first ? [heading(first.title, 0), ...first.fields.map(field)] : null}
      {later.length ? (
        <details className="sm:col-span-2">
          <summary className="cursor-pointer text-[0.8667rem] font-medium text-indigo-700">
            {variant === "work" ? "More details (priority, type, group, schedule, effort, cost)" : "More details (priority, schedule, effort, cost)"}
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">{later.flatMap((s, i) => [heading(s.title, i + 1), ...s.fields.map(field)])}</div>
        </details>
      ) : null}
      {hasAdditional ? field("additional") : null}
    </>
  );
}
