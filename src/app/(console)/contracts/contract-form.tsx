import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";

type Opt = { value: string; label: string };
const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export function ContractForm({
  action,
  types,
  vendors,
  technicians,
  values,
  owner,
  submitLabel,
  additional,
}: {
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
  action: Parameters<typeof ActionForm>[0]["action"];
  types: Opt[];
  vendors: Opt[];
  technicians: Opt[];
  values: Record<string, unknown>;
  owner: { id: string; name: string; email: string } | null;
  submitLabel: string;
}) {
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : values[k] instanceof Date ? day(values[k] as Date) : String(values[k]));
  const notify = (values.notifyUserIds as string[] | undefined) ?? [];
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-4xl space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Name" name="name">
          <Input name="name" defaultValue={v("name")} />
          <FieldError name="name" />
        </Field>
        <Field label="Type" name="contractTypeId">
          <Select name="contractTypeId" options={types} placeholder="— None —" defaultValue={v("contractTypeId")} />
        </Field>
        <Field label="Vendor" name="vendorId">
          <Select name="vendorId" options={vendors} placeholder="— None —" defaultValue={v("vendorId")} />
        </Field>
        <Field label="Starts" name="startDate">
          <Input name="startDate" type="date" defaultValue={v("startDate")} />
          <FieldError name="startDate" />
        </Field>
        <Field label="Ends" name="endDate">
          <Input name="endDate" type="date" defaultValue={v("endDate")} />
          <FieldError name="endDate" />
        </Field>
        <Field label="Value" name="value">
          <Input name="value" inputMode="decimal" defaultValue={v("value")} />
          <FieldError name="value" />
        </Field>
        <div>
          <span className="block text-sm font-medium text-slate-700">Owner</span>
          <UserPicker name="ownerId" initial={owner} label="Owner" />
        </div>
        <Field label="Remind this many days before it ends" name="notifyDaysBefore">
          <Input name="notifyDaysBefore" type="number" min={0} max={365} defaultValue={v("notifyDaysBefore") || "30"} />
          <FieldError name="notifyDaysBefore" />
        </Field>
        <Field label="Also remind" name="notifyUserIds" hint="The owner is always reminded.">
          <select id="notifyUserIds" name="notifyUserIds" multiple defaultValue={notify} className="mt-1 block h-24 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm">
            {technicians.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Description" name="description">
        <Textarea name="description" rows={3} defaultValue={v("description")} />
      </Field>
      {additional}
    </ActionForm>
  );
}
