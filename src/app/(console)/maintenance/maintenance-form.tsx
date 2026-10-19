import { DateTime } from "luxon";
import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";

type Opt = { value: string; label: string };
const MAINTENANCE_FIELD_LABELS = [
  ["siteId", "Site"],
  ["categoryId", "Category"],
  ["subCategoryId", "Sub category"],
  ["itemId", "Item"],
  ["impactId", "Impact"],
  ["urgencyId", "Urgency"],
  ["levelId", "Level"],
  ["modeId", "Mode"],
  ["requestTypeId", "Request type"],
] as const;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function MaintenanceForm({
  action,
  options,
  values,
  requester,
  submitLabel,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  options: { template: Opt[]; group: Opt[]; technician: Opt[]; priority: Opt[]; changeType: Opt[]; zones: string[]; requestFields?: Record<string, Opt[]> };
  values: Record<string, unknown>;
  requester: { id: string; name: string; email: string } | null;
  submitLabel: string;
}) {
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : String(values[k]));
  const zone = v("timeZone") || options.zones[0];
  const local = (d: unknown, fmt: string) => (d instanceof Date ? DateTime.fromJSDate(d, { zone }).toFormat(fmt) : "");
  const weekdays = (values.weekdays as number[] | undefined) ?? [];
  const rf = (values.requestFields as Record<string, string> | undefined) ?? {};
  const sel = (name: string, label: string, opts: Opt[], hint?: string) => (
    <Field label={label} name={name} hint={hint}>
      <Select name={name} options={opts} placeholder="— None —" defaultValue={v(name)} />
      <FieldError name={name} />
    </Field>
  );
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-4xl space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Schedule name" name="name">
          <Input name="name" defaultValue={v("name")} />
          <FieldError name="name" />
        </Field>
        <Field label="Raises" name="kind">
          <Select
            name="kind"
            options={[
              { value: "REQUEST", label: "A request" },
              { value: "CHANGE", label: "A change" },
              { value: "TASK", label: "A task (activity)" },
            ]}
            defaultValue={v("kind") || "REQUEST"}
          />
        </Field>
        <Field label="Subject of each record" name="subject" hint="May use $date, $day, $month, $year, $time and $schedule.">
          <Input name="subject" defaultValue={v("subject")} />
          <FieldError name="subject" />
        </Field>
      </div>
      <Field label="Description" name="description">
        <Textarea name="description" rows={3} defaultValue={v("description")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <span className="block text-sm font-medium text-slate-700">Requester</span>
          <UserPicker name="requesterId" initial={requester} label="Requester" />
          <FieldError name="requesterId" />
        </div>
        {sel("templateId", "Request template", options.template, "Requests only.")}
        {sel("changeTypeId", "Change type", options.changeType, "Changes only; sets the workflow.")}
        {sel("groupId", "Group", options.group)}
        {sel("technicianId", "Technician (or change owner)", options.technician)}
        {sel("priorityId", "Priority", options.priority)}
      </div>
      {options.requestFields ? (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-slate-700">More request fields (requests only)</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            {MAINTENANCE_FIELD_LABELS.map(([key, label]) => (
              <Field key={key} label={label} name={`rf_${key}`}>
                <Select name={`rf_${key}`} options={options.requestFields?.[key] ?? []} placeholder="— None —" defaultValue={rf[key] ?? ""} />
                <FieldError name={`rf_${key}`} />
              </Field>
            ))}
            <Field label="Emails to notify" name="emailsToNotify" hint="Told about each request raised; separate with commas.">
              <Input name="emailsToNotify" defaultValue={((values.emailsToNotify as string[] | undefined) ?? []).join(", ")} />
              <FieldError name="emailsToNotify" />
            </Field>
          </div>
        </fieldset>
      ) : null}
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">When</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="First run" name="startsAt">
            <Input name="startsAt" type="datetime-local" defaultValue={local(values.startsAt, "yyyy-LL-dd'T'HH:mm")} />
            <FieldError name="startsAt" />
          </Field>
          <Field label="Time zone" name="timeZone">
            <Select name="timeZone" options={options.zones.map((z) => ({ value: z, label: z }))} defaultValue={zone} />
          </Field>
          <Field label="Repeats" name="recurrence">
            <Select
              name="recurrence"
              options={[
                { value: "NONE", label: "Once" },
                { value: "DAILY", label: "Daily" },
                { value: "WEEKLY", label: "Weekly" },
                { value: "MONTHLY", label: "Monthly (same day)" },
              ]}
              defaultValue={v("recurrence") || "WEEKLY"}
            />
          </Field>
          <Field label="Every" name="interval" hint="1 = every day / week / month">
            <Input name="interval" type="number" min={1} max={52} defaultValue={v("interval") || "1"} />
          </Field>
          <Field label="Stop after (optional)" name="until">
            <Input name="until" type="date" defaultValue={local(values.until, "yyyy-LL-dd")} />
            <FieldError name="until" />
          </Field>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {WEEKDAYS.map((d, i) => (
            <Checkbox key={d} name="weekdays" value={String(i + 1)} label={d} defaultChecked={weekdays.includes(i + 1)} />
          ))}
        </div>
        <p className="text-xs text-slate-500">Weekly only. None ticked means the weekday of the first run.</p>
      </fieldset>
      <Checkbox name="isActive" label="Active" defaultChecked={values.isActive === undefined ? true : Boolean(values.isActive)} />
    </ActionForm>
  );
}
