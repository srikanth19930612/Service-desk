import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";

type Opt = { value: string; label: string };

export function CiForm({
  action,
  types,
  states,
  sites,
  values,
  owner,
  managedBy = null,
  submitLabel,
  cancelHref,
  additional,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  types: Opt[];
  /** CI states (Setup > CMDB > CI states); the first is preselected on a new CI. */
  states: Opt[];
  sites: Opt[];
  values: { name?: string; ciTypeId?: string; stateId?: string; description?: string | null; siteId?: string | null };
  owner: { id: string; name: string; email: string } | null;
  /** "Managed by": told of the CI's downtimes like the owner. */
  managedBy?: { id: string; name: string; email: string } | null;
  submitLabel: string;
  /** Where Cancel goes: the CMDB list for a new CI, the record for an existing one. */
  cancelHref: string;
  /** Additional fields for the CI type (RecordFieldInputs). */
  additional?: React.ReactNode;
}) {
  return (
    <ActionForm action={action} className="sd-form space-y-6" hideSubmit hideMessages>
      <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2">
        <Field label="Name" name="name" hint="Unique names make relationships easier to add.">
          <Input name="name" defaultValue={values.name ?? ""} />
          <FieldError name="name" />
        </Field>
        <Field label="CI type" name="ciTypeId">
          <Select name="ciTypeId" options={types} placeholder="— Select —" defaultValue={values.ciTypeId ?? ""} />
          <FieldError name="ciTypeId" />
        </Field>
        <Field label="State" name="stateId" hint="End-of-life CIs keep their links but get no new ones.">
          <Select name="stateId" options={states} defaultValue={values.stateId ?? states[0]?.value ?? ""} />
          <FieldError name="stateId" />
        </Field>
        <Field label="Site" name="siteId">
          <Select name="siteId" options={sites} placeholder="— None —" defaultValue={values.siteId ?? ""} />
        </Field>
        <div className="field">
          <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">Owner</span>
          <div className="field-control min-w-0">
            <UserPicker name="ownerId" initial={owner} label="Owner" />
          </div>
        </div>
        <div className="field">
          <span className="field-label block text-[0.8125rem] font-semibold text-sd-text">Managed by</span>
          <div className="field-control min-w-0">
            <UserPicker name="managedById" initial={managedBy} label="Managed by" />
          </div>
        </div>
      </div>
      <Field label="Description" name="description">
        <Textarea name="description" rows={4} defaultValue={values.description ?? ""} />
      </Field>
      {additional}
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
