import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";

type Opt = { value: string; label: string };
const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

/** The key field is always empty: leaving it empty keeps the stored key. */
export function LicenseForm({
  action,
  software,
  vendors,
  values,
  hasKey,
  canSeeKey,
  submitLabel,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  software: Opt[];
  vendors: Opt[];
  values: Record<string, unknown>;
  hasKey: boolean;
  /** Only asset admins see and set licence keys. */
  canSeeKey: boolean;
  submitLabel: string;
}) {
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : values[k] instanceof Date ? day(values[k] as Date) : String(values[k]));
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-3xl space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Software" name="softwareId">
          <Select name="softwareId" options={software} placeholder="— Select —" defaultValue={v("softwareId")} />
          <FieldError name="softwareId" />
        </Field>
        <Field label="Licence name" name="name" hint="Such as the contract or order reference.">
          <Input name="name" defaultValue={v("name")} />
          <FieldError name="name" />
        </Field>
        <Field label="Type" name="licenseType">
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
      </div>
      <Field label="Notes" name="notes">
        <Textarea name="notes" rows={3} defaultValue={v("notes")} />
      </Field>
    </ActionForm>
  );
}
