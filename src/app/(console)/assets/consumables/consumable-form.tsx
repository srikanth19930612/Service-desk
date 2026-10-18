import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";

type Option = { value: string; label: string };
type Values = {
  name?: string;
  description?: string | null;
  category?: string | null;
  unit?: string;
  siteId?: string | null;
  vendorId?: string | null;
  unitCost?: string | null;
  reorderLevel?: number;
  reorderQuantity?: number | null;
  isActive?: boolean;
};

export function ConsumableForm({ action, values, sites, vendors, submitLabel }: { action: Parameters<typeof ActionForm>[0]["action"]; values: Values; sites: Option[]; vendors: Option[]; submitLabel: string }) {
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-3xl space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" name="name">
          <Input name="name" defaultValue={values.name ?? ""} maxLength={200} />
          <FieldError name="name" />
        </Field>
        <Field label="Category" name="category" hint="For example: Toner, Cables, Peripherals.">
          <Input name="category" defaultValue={values.category ?? ""} maxLength={100} />
        </Field>
        <Field label="Unit" name="unit" hint="How it is counted: each, box, metre…">
          <Input name="unit" defaultValue={values.unit ?? "each"} maxLength={30} />
          <FieldError name="unit" />
        </Field>
        <Field label="Site" name="siteId">
          <Select name="siteId" placeholder="— No site —" defaultValue={values.siteId ?? ""} options={sites} />
        </Field>
        <Field label="Vendor" name="vendorId">
          <Select name="vendorId" placeholder="— None —" defaultValue={values.vendorId ?? ""} options={vendors} />
        </Field>
        <Field label="Unit cost" name="unitCost">
          <Input name="unitCost" type="number" min={0} step="0.01" defaultValue={values.unitCost ?? ""} />
          <FieldError name="unitCost" />
        </Field>
        <Field label="Reorder level" name="reorderLevel" hint="Alert when stock falls to this or below. 0: no alert.">
          <Input name="reorderLevel" type="number" min={0} defaultValue={values.reorderLevel ?? 0} />
          <FieldError name="reorderLevel" />
        </Field>
        <Field label="Reorder quantity" name="reorderQuantity" hint="How many you usually order.">
          <Input name="reorderQuantity" type="number" min={1} defaultValue={values.reorderQuantity ?? ""} />
          <FieldError name="reorderQuantity" />
        </Field>
      </div>
      <Field label="Description" name="description">
        <Textarea name="description" rows={3} defaultValue={values.description ?? ""} />
      </Field>
      <Checkbox name="isActive" label="Active" defaultChecked={values.isActive ?? true} />
    </ActionForm>
  );
}
