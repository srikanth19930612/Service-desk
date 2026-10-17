import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import type { ReleaseOptions } from "@/lib/releases/options";
import { RELEASE_ROLES } from "@/lib/releases/stages";

const local = (d?: Date | null) => (d ? new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "");

export function ReleaseForm({
  action,
  options,
  values: raw,
  requester,
  canAssign,
  submitLabel,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  options: ReleaseOptions;
  values: Record<string, unknown>;
  requester: { id: string; name: string; email: string } | null;
  canAssign: boolean;
  submitLabel: string;
}) {
  const values = Object.fromEntries(Object.entries(raw).map(([k, x]) => [k, typeof x === "string" ? x : null])) as Record<string, string | null>;
  const sel = (name: string, label: string, opts: { value: string; label: string }[]) => (
    <Field label={label} name={name}>
      <Select name={name} options={opts} placeholder="— Select —" defaultValue={values[name] ?? ""} />
      <FieldError name={name} />
    </Field>
  );
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-5xl space-y-6">
      <section className="space-y-4">
        <Field label="Title" name="title">
          <Input name="title" defaultValue={values.title ?? ""} maxLength={250} />
          <FieldError name="title" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" rows={5} defaultValue={values.description ?? ""} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <span className="block text-sm font-medium text-slate-700">Requester</span>
            <UserPicker name="requesterId" initial={requester} label="Requester" />
          </div>
          {sel("priorityId", "Priority", options.priority)}
          {sel("riskId", "Risk", options.risk)}
          {sel("siteId", "Site", options.site)}
          {canAssign ? sel("groupId", "Group", options.group) : <input type="hidden" name="groupId" value={values.groupId ?? ""} />}
          <Field label="Services affected" name="servicesAffected">
            <Input name="servicesAffected" defaultValue={values.servicesAffected ?? ""} />
          </Field>
        </div>
      </section>
      <section>
        <h2 className="mb-3 font-semibold">People</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {RELEASE_ROLES.filter((r) => r.key !== "requester").map((r) =>
            canAssign ? <div key={r.field}>{sel(r.field, r.label, options.technician)}</div> : <input key={r.field} type="hidden" name={r.field} value={values[r.field] ?? ""} />,
          )}
        </div>
      </section>
      <section>
        <h2 className="mb-3 font-semibold">Schedule</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Scheduled start" name="scheduledStart">
            <Input name="scheduledStart" type="datetime-local" defaultValue={local(raw.scheduledStart as Date | null)} />
          </Field>
          <Field label="Scheduled end" name="scheduledEnd">
            <Input name="scheduledEnd" type="datetime-local" defaultValue={local(raw.scheduledEnd as Date | null)} />
            <FieldError name="scheduledEnd" />
          </Field>
        </div>
      </section>
    </ActionForm>
  );
}
