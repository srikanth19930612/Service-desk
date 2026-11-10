import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input, Select } from "@/components/ui";
import type { AssetOptions } from "@/lib/assets/options";
import type { GroupCriteria } from "@/lib/assets/groups";
import { KIND_LABEL } from "@/lib/assets/tree";

/** Name, kind and (for dynamic groups) the conditions an asset must meet, all of them. */
export function GroupForm({
  action,
  values,
  options,
  submitLabel,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  values: { name?: string; description?: string | null; kind?: "STATIC" | "DYNAMIC"; criteria?: GroupCriteria };
  options: AssetOptions;
  submitLabel: string;
}) {
  const c = values.criteria ?? {};
  const pick = (key: keyof GroupCriteria, label: string, opts: { value: string; label: string }[]) => (
    <Field label={label} name={`c_${key}`}>
      <Select name={`c_${key}`} placeholder="— Any —" defaultValue={c[key] ?? ""} options={opts} />
    </Field>
  );
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="space-y-3">
      <Field label="Group name" name="name">
        <Input name="name" defaultValue={values.name ?? ""} maxLength={120} />
        <FieldError name="name" />
      </Field>
      <Field label="About this group" name="description">
        <Input name="description" defaultValue={values.description ?? ""} maxLength={1000} />
      </Field>
      <Field label="Kind" name="kind">
        <Select
          name="kind"
          defaultValue={values.kind ?? "STATIC"}
          options={[
            { value: "STATIC", label: "Static: I add and remove assets" },
            { value: "DYNAMIC", label: "Dynamic: every asset meeting the conditions" },
          ]}
        />
      </Field>
      <fieldset className="min-w-0 rounded-md border border-slate-200 p-3">
        <legend className="px-1 text-sm font-medium text-slate-700">Conditions (dynamic groups)</legend>
        <FieldError name="criteria" />
        <div className="grid gap-3 sm:grid-cols-2">
          {pick(
            "productKind",
            "Kind of asset",
            Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })),
          )}
          {pick("productTypeId", "Product type", options.productType)}
          {pick("productId", "Product", options.product)}
          {pick("stateId", "State", options.state)}
          {pick("siteId", "Site", options.site)}
          {pick("departmentId", "Department", options.department)}
          {pick("vendorId", "Vendor", options.vendor)}
        </div>
      </fieldset>
    </ActionForm>
  );
}
