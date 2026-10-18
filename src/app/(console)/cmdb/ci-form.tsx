import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";

type Opt = { value: string; label: string };

export function CiForm({
  action,
  types,
  sites,
  values,
  owner,
  submitLabel,
  additional,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  types: Opt[];
  sites: Opt[];
  values: { name?: string; ciTypeId?: string; status?: string; description?: string | null; siteId?: string | null };
  owner: { id: string; name: string; email: string } | null;
  submitLabel: string;
  /** Additional fields for the CI type (RecordFieldInputs). */
  additional?: React.ReactNode;
}) {
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-3xl space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" name="name" hint="Unique names make relationships easier to add.">
          <Input name="name" defaultValue={values.name ?? ""} />
          <FieldError name="name" />
        </Field>
        <Field label="CI type" name="ciTypeId">
          <Select name="ciTypeId" options={types} placeholder="— Select —" defaultValue={values.ciTypeId ?? ""} />
          <FieldError name="ciTypeId" />
        </Field>
        <Field label="Status" name="status">
          <Select
            name="status"
            options={[
              { value: "PLANNED", label: "Planned" },
              { value: "ACTIVE", label: "Active" },
              { value: "MAINTENANCE", label: "In maintenance" },
              { value: "RETIRED", label: "Retired" },
            ]}
            defaultValue={values.status ?? "ACTIVE"}
          />
        </Field>
        <Field label="Site" name="siteId">
          <Select name="siteId" options={sites} placeholder="— None —" defaultValue={values.siteId ?? ""} />
        </Field>
        <div>
          <span className="block text-sm font-medium text-slate-700">Owner</span>
          <UserPicker name="ownerId" initial={owner} label="Owner" />
        </div>
      </div>
      <Field label="Description" name="description">
        <Textarea name="description" rows={4} defaultValue={values.description ?? ""} />
      </Field>
      {additional}
    </ActionForm>
  );
}
