import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { RENEWAL_LABELS } from "@/lib/assets/software";

type Opt = { value: string; label: string };
const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

/** The key field is always empty: leaving it empty keeps the stored key. */
export function LicenseForm({
  action,
  software,
  vendors,
  contracts = [],
  licenseTypes = [],
  sites = [],
  departments = [],
  values,
  hasKey,
  canSeeKey,
  submitLabel,
  cancelHref,
  additional,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  /** Additional fields (RecordFieldInputs), shown after the notes. */
  additional?: React.ReactNode;
  software: Opt[];
  vendors: Opt[];
  /** Contracts the licence can be bought under. */
  contracts?: Opt[];
  /** Licence types from Setup (name and manufacturer). */
  licenseTypes?: Opt[];
  /** Sites a licence can be allocated to, and departments it can be purchased for. */
  sites?: Opt[];
  departments?: Opt[];
  values: Record<string, unknown>;
  hasKey: boolean;
  /** Only asset admins see and set licence keys. */
  canSeeKey: boolean;
  submitLabel: string;
  /** Where Cancel goes: the software list for a new licence, the licence for an existing one. */
  cancelHref: string;
}) {
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : values[k] instanceof Date ? day(values[k] as Date) : String(values[k]));
  return (
    <ActionForm action={action} className="sd-form space-y-6" hideSubmit hideMessages>
      <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2">
        <Field label="Software" name="softwareId">
          <Select name="softwareId" options={software} placeholder="— Select —" defaultValue={v("softwareId")} />
          <FieldError name="softwareId" />
        </Field>
        <Field label="Licence name" name="name" hint="Such as the contract or order reference.">
          <Input name="name" defaultValue={v("name")} />
          <FieldError name="name" />
        </Field>
        <Field label="Licence type" name="licenseTypeId" hint="From Setup > Software licence types; decides how installations are counted.">
          <Select name="licenseTypeId" options={licenseTypes} placeholder="— None —" defaultValue={v("licenseTypeId")} />
          <FieldError name="licenseTypeId" />
        </Field>
        <Field label="Counting" name="licenseType" hint="Used when no licence type is chosen.">
          <Select
            name="licenseType"
            options={[
              { value: "PER_SEAT", label: "Per seat" },
              { value: "VOLUME", label: "Volume" },
              { value: "SITE", label: "Site (unlimited)" },
              { value: "SUBSCRIPTION", label: "Subscription" },
            ]}
            defaultValue={v("licenseType") || "PER_SEAT"}
          />
        </Field>
        <Field label="Seats" name="seats" hint="Leave empty for unlimited.">
          <Input name="seats" type="number" min={0} defaultValue={v("seats")} />
          <FieldError name="seats" />
        </Field>
        {canSeeKey ? (
          <Field label="Licence key" name="licenseKey" hint={hasKey ? "A key is stored. Leave empty to keep it." : "Stored privately; only asset admins can see it."}>
            <Input name="licenseKey" autoComplete="off" />
          </Field>
        ) : null}
        <Field label="Vendor" name="vendorId">
          <Select name="vendorId" options={vendors} placeholder="— None —" defaultValue={v("vendorId")} />
        </Field>
        <Field label="Contract" name="contractId">
          <Select name="contractId" options={contracts} placeholder="— None —" defaultValue={v("contractId")} />
          <FieldError name="contractId" />
        </Field>
        <Field label="Purchased" name="purchaseDate">
          <Input name="purchaseDate" type="date" defaultValue={v("purchaseDate")} />
        </Field>
        <Field label="Expires" name="expiresAt">
          <Input name="expiresAt" type="date" defaultValue={v("expiresAt")} />
          <FieldError name="expiresAt" />
        </Field>
        <Field label="Cost" name="cost">
          <Input name="cost" inputMode="decimal" defaultValue={v("cost")} />
          <FieldError name="cost" />
        </Field>
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-slate-700">Organisation licence</legend>
          <div role="radiogroup" aria-label="Organisation licence" className="flex gap-5 text-[0.8667rem] text-slate-700">
            <label className="flex items-center gap-2">
              <input type="radio" name="isOrganization" value="yes" defaultChecked={values.isOrganization === true} /> Yes
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="isOrganization" value="no" defaultChecked={values.isOrganization !== true} /> No
            </label>
          </div>
          <p className="mt-1 text-xs text-slate-500">An organisation licence covers the whole organisation, so it has no site.</p>
        </fieldset>
        <Field label="Allocated to site" name="siteId">
          <Select name="siteId" options={sites} placeholder="— None —" defaultValue={v("siteId")} />
        </Field>
        <Field label="Purchased for" name="departmentId">
          <Select name="departmentId" options={departments} placeholder="— None —" defaultValue={v("departmentId")} />
        </Field>
        <Field label="Renewal type" name="renewalType">
          <Select name="renewalType" options={Object.entries(RENEWAL_LABELS).map(([value, label]) => ({ value, label }))} placeholder="— None —" defaultValue={v("renewalType")} />
          <FieldError name="renewalType" />
        </Field>
      </div>
      <Field label="Notes" name="notes">
        <Textarea name="notes" rows={3} defaultValue={v("notes")} />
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
