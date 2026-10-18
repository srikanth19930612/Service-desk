import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import type { AssetOptions } from "@/lib/assets/options";
import { DEPRECIATION_LABEL } from "@/lib/assets/value";

const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export function AssetForm({
  action,
  options,
  values: raw,
  user,
  parentTag,
  submitLabel,
  additional,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  options: AssetOptions;
  values: Record<string, unknown>;
  user: { id: string; name: string; email: string } | null;
  parentTag: string | null;
  submitLabel: string;
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
}) {
  const v = (k: string) => {
    const x = raw[k];
    return x === null || x === undefined ? "" : x instanceof Date ? day(x) : String(x);
  };
  const text = (name: string, label: string, extra?: React.ComponentProps<"input">, hint?: string) => (
    <Field label={label} name={name} hint={hint}>
      <Input name={name} defaultValue={v(name)} {...extra} />
      <FieldError name={name} />
    </Field>
  );
  const sel = (name: string, label: string, opts: { value: string; label: string }[], placeholder = "— Select —", hint?: string) => (
    <Field label={label} name={name} hint={hint}>
      <Select name={name} options={opts} placeholder={placeholder} defaultValue={v(name)} />
      <FieldError name={name} />
    </Field>
  );
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-5xl space-y-6">
      <section className="grid gap-4 sm:grid-cols-3">
        {text("name", "Name", { maxLength: 200 })}
        {sel("productId", "Product", options.product)}
        {text("tag", "Asset tag", { maxLength: 60 }, "Leave empty to number it automatically.")}
        {text("serialNumber", "Serial number", { maxLength: 120 })}
        {sel("stateId", "State", options.state, "— Automatic —", "Assigning puts it in use; returning puts it back in store.")}
        {text("parentTag", "Part of (asset tag)", { defaultValue: parentTag ?? "" }, "For components fitted inside another asset.")}
      </section>
      <section>
        <h2 className="mb-3 font-semibold">Where and who</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <span className="block text-sm font-medium text-slate-700">Assigned to</span>
            <UserPicker name="userId" initial={user} label="Assigned to" />
            <FieldError name="userId" />
          </div>
          {sel("siteId", "Site", options.site)}
          {sel("departmentId", "Department", options.department)}
          {text("location", "Location", { maxLength: 200 }, "Room, rack or desk.")}
        </div>
      </section>
      <section>
        <h2 className="mb-3 font-semibold">Purchase and value</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {sel("vendorId", "Vendor", options.vendor)}
          {text("purchaseDate", "Purchase date", { type: "date" })}
          {text("purchaseCost", "Purchase cost", { inputMode: "decimal" })}
          {text("usefulLifeMonths", "Useful life (months)", { type: "number", min: 1, max: 600 }, "Used for the book value.")}
          <Field label="Depreciation" name="depreciationMethod">
            <Select name="depreciationMethod" defaultValue={v("depreciationMethod") || "STRAIGHT_LINE"} options={Object.entries(DEPRECIATION_LABEL).map(([value, label]) => ({ value, label }))} />
          </Field>
          {text("salvageValue", "Value at end of life", { inputMode: "decimal" })}
          {text("warrantyExpiry", "Warranty ends", { type: "date" })}
        </div>
      </section>
      <section>
        <h2 className="mb-3 font-semibold">Network</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {text("hostname", "Host name", { maxLength: 120 })}
          {text("ipAddress", "IP address", { maxLength: 64 })}
          {text("macAddress", "MAC address", { maxLength: 64 })}
        </div>
      </section>
      <Field label="Notes" name="notes">
        <Textarea name="notes" rows={3} defaultValue={v("notes")} />
      </Field>
      {additional}
    </ActionForm>
  );
}
