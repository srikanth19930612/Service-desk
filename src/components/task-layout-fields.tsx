// A task form's fields in its task layout's sections (src/lib/tasks/layout.ts). Request tasks
// and the tasks of problems, changes and releases keep their own words for a few fields; a
// project task's own fields stand in for Due, Scheduled start, % completed and Estimated
// effort (PROJECT_TASK_FIELD), and its Milestone follows the Title.
import { Fragment, type ReactNode } from "react";
import { FieldError } from "@/components/action-form";
import { CustomFieldInput } from "@/components/custom-field-inputs";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { isCustomProperty } from "@/lib/custom-property";
import { FORM_MARKER } from "@/lib/record-fields";
import { formFieldsFor, parseValues } from "@/lib/requests/custom-fields";
import { SharedTaskField, type SharedTaskFieldKey, type TaskFieldValues } from "@/components/task-field-inputs";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { toLocalInput } from "@/lib/local-time";
import type { CustomFieldDef } from "@/lib/requests/custom-fields";
import { PROJECT_TASK_FIELD, projectTaskLayout, taskFieldsInBlock, type TaskField, type TaskLayoutShape } from "@/lib/tasks/layout";

type Opt = { value: string; label: string };
export type TaskLayoutValues = TaskFieldValues & {
  title?: string;
  ownerId?: string | null;
  dueAt?: Date | null;
  description?: string | null;
  customFields?: unknown;
  /** Project tasks only. */
  milestoneId?: string | null;
  startDate?: Date | null;
  dueDate?: Date | null;
  percent?: number | null;
  estimatedHours?: number | null;
};

/**
 * "request": Type and a one-line Description; "work": Task type and Details as a text box;
 * "project": as "work", with the project task's own date, progress and estimate fields.
 */
export type TaskFormVariant = "request" | "work" | "project";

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
  milestones = [],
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
  /** Project tasks: the project's milestones. */
  milestones?: Opt[];
}) {
  const v = values ?? {};
  const id = (k: string) => `${idPrefix}${k}`;
  const day = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : "");
  const field = (k: TaskField): ReactNode => {
    if (isCustomProperty(k)) {
      // An additional field placed on its own (one the form has, that is). The marker tells the
      // action the form showed additional fields, as the block's does.
      const def = formFieldsFor(defs, "console").find((f) => f.key === k.slice(3));
      return def ? (
        <Fragment key={k}>
          <input type="hidden" name={FORM_MARKER} value="1" />
          <CustomFieldInput f={def} values={parseValues(v.customFields)} idPrefix={idPrefix} />
        </Fragment>
      ) : null;
    }
    // A project task's own field in place of the layout's, where it has one.
    const own = variant === "project" ? PROJECT_TASK_FIELD[k] : undefined;
    if (own) {
      const date = own.name === "dueDate" || own.name === "startDate";
      const value = own.name === "dueDate" ? day(v.dueDate) : own.name === "startDate" ? day(v.startDate) : own.name === "percent" ? String(v.percent ?? 0) : String(v.estimatedHours ?? "");
      return (
        <Field key={k} label={own.label} name={own.name} id={id(own.name)}>
          <Input id={id(own.name)} name={own.name} type={date ? "date" : "number"} min={date ? undefined : 0} max={own.name === "percent" ? 100 : undefined} defaultValue={value} />
          <FieldError name={own.name} />
        </Field>
      );
    }
    switch (k) {
      case "title":
        return (
          <Fragment key={k}>
            <Field label="Title" name="title" id={id("title")}>
              <Input id={id("title")} name="title" defaultValue={v.title ?? ""} />
              <FieldError name="title" />
            </Field>
            {variant === "project" ? (
              <Field label="Milestone" name="milestoneId" id={id("milestoneId")}>
                <Select id={id("milestoneId")} name="milestoneId" options={milestones} placeholder="— None —" defaultValue={v.milestoneId ?? ""} />
              </Field>
            ) : null}
          </Fragment>
        );
      case "ownerId":
        return (
          <Field key={k} label="Owner" name="ownerId" id={id("ownerId")}>
            <Select id={id("ownerId")} name="ownerId" options={technicians} placeholder={variant === "request" ? "— None —" : "— Nobody —"} defaultValue={v.ownerId ?? ""} />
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
      case "additional": {
        // The block: the additional fields not placed on their own.
        const inBlock = taskFieldsInBlock(defs, layout);
        return inBlock.length ? (
          <div key={k} className="sm:col-span-2">
            <RecordFieldInputs defs={inBlock} values={v.customFields ?? {}} idPrefix={idPrefix} />
          </div>
        ) : null;
      }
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
  const sections = (variant === "project" ? projectTaskLayout(layout) : layout).sections.filter((s) => s.fields.length);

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
            {variant === "work" ? "More details (priority, type, group, schedule, effort, cost)" : variant === "project" ? "More details (priority, type, group, actual dates, cost)" : "More details (priority, schedule, effort, cost)"}
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">{later.flatMap((s, i) => [heading(s.title, i + 1), ...s.fields.map(field)])}</div>
        </details>
      ) : null}
      {hasAdditional ? field("additional") : null}
    </>
  );
}
