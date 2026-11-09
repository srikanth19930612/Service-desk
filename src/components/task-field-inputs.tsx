// The task fields every kind of task shares (src/lib/tasks/fields.ts), as one form section.
// `idPrefix` keeps element ids unique when a page shows several task forms. SharedTaskField
// draws one of them, so a task layout can place each where it likes.
import { FieldError } from "@/components/action-form";
import { Field, Input, Select } from "@/components/ui";
import { toLocalInput } from "@/lib/local-time";
import { NOTIFY_BEFORE } from "@/lib/tasks/fields";

type Opt = { value: string; label: string };
export type TaskFieldValues = {
  priorityId?: string | null;
  taskTypeId?: string | null;
  groupId?: string | null;
  scheduledStart?: Date | null;
  scheduledEnd?: Date | null;
  actualStart?: Date | null;
  actualEnd?: Date | null;
  estimatedMinutes?: number | null;
  percentComplete?: number | null;
  additionalCost?: { toString(): string } | number | string | null;
  notifyBeforeMinutes?: number | null;
  notifyBeforeEndMinutes?: number | null;
};

/** The shared fields one by one (task layout keys). */
export type SharedTaskFieldKey =
  | "priorityId"
  | "taskTypeId"
  | "groupId"
  | "scheduledStart"
  | "scheduledEnd"
  | "actualStart"
  | "actualEnd"
  | "effort"
  | "percentComplete"
  | "additionalCost"
  | "notifyBefore"
  | "notifyBeforeEnd";

type SharedProps = { values?: TaskFieldValues; priorities: Opt[]; taskTypes?: Opt[]; groups?: Opt[]; idPrefix?: string };

const DATE_LABEL = { scheduledStart: "Scheduled start", scheduledEnd: "Scheduled end", actualStart: "Actual start", actualEnd: "Actual end" } as const;
const notifyOptions = NOTIFY_BEFORE.map((o) => ({ value: String(o.value), label: o.label }));

/** One shared task field, as the task forms show it. */
export function SharedTaskField({ field, values = {}, priorities, taskTypes = [], groups = [], idPrefix = "" }: SharedProps & { field: SharedTaskFieldKey }) {
  const id = (k: string) => `${idPrefix}${k}`;
  switch (field) {
    case "priorityId":
      return (
        <Field label="Priority" name="priorityId" id={id("priorityId")}>
          <Select id={id("priorityId")} name="priorityId" options={priorities} placeholder="— None —" defaultValue={values.priorityId ?? ""} />
        </Field>
      );
    case "taskTypeId":
      return (
        <Field label="Task type" name="taskTypeId" id={id("taskTypeId")}>
          <Select id={id("taskTypeId")} name="taskTypeId" options={taskTypes} placeholder="— None —" defaultValue={values.taskTypeId ?? ""} />
        </Field>
      );
    case "groupId":
      return (
        <Field label="Group" name="groupId" id={id("groupId")}>
          <Select id={id("groupId")} name="groupId" options={groups} placeholder="— None —" defaultValue={values.groupId ?? ""} />
        </Field>
      );
    case "scheduledStart":
    case "scheduledEnd":
    case "actualStart":
    case "actualEnd":
      return (
        <Field label={DATE_LABEL[field]} name={field} id={id(field)}>
          <Input id={id(field)} name={field} type="datetime-local" defaultValue={values[field] ? toLocalInput(values[field]) : ""} />
          <FieldError name={field} />
        </Field>
      );
    case "effort": {
      const effort = values.estimatedMinutes ?? 0;
      const days = Math.floor(effort / (24 * 60));
      const hours = Math.floor((effort % (24 * 60)) / 60);
      const minutes = effort % 60;
      return (
        <fieldset className="field">
          <legend className="field-label block text-[0.8125rem] font-semibold text-sd-text">Estimated effort</legend>
          <div className="flex items-center gap-1 text-[0.8667rem] text-slate-600">
            <Input name="effortDays" type="number" min={0} max={365} aria-label="Effort days" defaultValue={days || ""} className="w-16" /> d
            <Input name="effortHours" type="number" min={0} max={23} aria-label="Effort hours" defaultValue={hours || ""} className="w-16" /> h
            <Input name="effortMinutes" type="number" min={0} max={59} aria-label="Effort minutes" defaultValue={minutes || ""} className="w-16" /> m
          </div>
          <FieldError name="estimatedMinutes" />
        </fieldset>
      );
    }
    case "percentComplete":
      return (
        <Field label="% completed" name="percentComplete" id={id("percentComplete")}>
          <Input id={id("percentComplete")} name="percentComplete" type="number" min={0} max={100} defaultValue={values.percentComplete ?? ""} />
          <FieldError name="percentComplete" />
        </Field>
      );
    case "additionalCost":
      return (
        <Field label="Additional cost" name="additionalCost" id={id("additionalCost")}>
          <Input
            id={id("additionalCost")}
            name="additionalCost"
            inputMode="decimal"
            defaultValue={values.additionalCost === null || values.additionalCost === undefined ? "" : String(values.additionalCost)}
          />
          <FieldError name="additionalCost" />
        </Field>
      );
    case "notifyBefore":
      return (
        <Field label="Notify before scheduled start" name="notifyBeforeMinutes" id={id("notifyBeforeMinutes")}>
          <Select id={id("notifyBeforeMinutes")} name="notifyBeforeMinutes" options={notifyOptions} placeholder="Never" defaultValue={values.notifyBeforeMinutes ? String(values.notifyBeforeMinutes) : ""} />
        </Field>
      );
    case "notifyBeforeEnd":
      return (
        <Field label="Notify before scheduled end" name="notifyBeforeEndMinutes" id={id("notifyBeforeEndMinutes")}>
          <Select
            id={id("notifyBeforeEndMinutes")}
            name="notifyBeforeEndMinutes"
            options={notifyOptions}
            placeholder="Never"
            defaultValue={values.notifyBeforeEndMinutes ? String(values.notifyBeforeEndMinutes) : ""}
          />
        </Field>
      );
  }
}

export function TaskFieldInputs({
  values = {},
  priorities,
  taskTypes,
  groups,
  idPrefix = "",
  showPercent = true,
  showSchedule = true,
  showEffort = true,
  noEndReminder = false,
}: {
  values?: TaskFieldValues;
  priorities: Opt[];
  /** Leave out when the form already has its own task type field. */
  taskTypes?: Opt[];
  /** Leave out when the form already has its own group field. */
  groups?: Opt[];
  idPrefix?: string;
  /** Project tasks keep their own % and start / due fields. */
  showPercent?: boolean;
  showSchedule?: boolean;
  /** Project tasks keep their own estimate in hours. */
  showEffort?: boolean;
  /** Task templates have no end reminder. */
  noEndReminder?: boolean;
}) {
  const fields: SharedTaskFieldKey[] = [
    "priorityId",
    ...(taskTypes ? (["taskTypeId"] as const) : []),
    ...(groups ? (["groupId"] as const) : []),
    ...(showSchedule ? (["scheduledStart", "scheduledEnd"] as const) : []),
    "actualStart",
    "actualEnd",
    ...(showEffort ? (["effort"] as const) : []),
    ...(showPercent ? (["percentComplete"] as const) : []),
    "additionalCost",
    "notifyBefore",
    ...(noEndReminder ? [] : (["notifyBeforeEnd"] as const)),
  ];
  return (
    <>
      {fields.map((f) => (
        <SharedTaskField key={f} field={f} values={values} priorities={priorities} taskTypes={taskTypes} groups={groups} idPrefix={idPrefix} />
      ))}
    </>
  );
}
