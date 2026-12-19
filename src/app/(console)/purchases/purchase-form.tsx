import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { PurchaseLineRows, type FormLine } from "./line-rows";

type Opt = { value: string; label: string };
type Line = { productId: string | null; serviceId?: string | null; description: string; quantity: number; unitPrice: unknown; partNumber?: string | null; taxRate?: unknown; costCenterId?: string | null; glCodeId?: string | null };
const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
/** A line as its row shows it: the picker's value (a product id, or "service:<id>") and each box's text. */
const asRow = (l: Line): FormLine => ({
  item: l.serviceId ? `service:${l.serviceId}` : (l.productId ?? ""),
  description: l.description ?? "",
  partNumber: l.partNumber ?? "",
  quantity: String(l.quantity),
  unitPrice: String(l.unitPrice),
  // A zero tax rate is left empty; beside a price, the action reads empty as none.
  taxRate: l.taxRate !== undefined && Number(l.taxRate) ? String(l.taxRate) : "",
  costCenterId: l.costCenterId ?? "",
  glCodeId: l.glCodeId ?? "",
});
// Two columns of side-labelled fields under section headings, as on the reference forms.
const grid = "grid grid-cols-1 gap-x-8 gap-y-3 lg:grid-cols-2";
const heading = "mb-3 w-full border-b border-sd-border pb-1 text-[0.8667rem] font-semibold text-sd-title";

export function PurchaseForm({
  action,
  options,
  values,
  lines,
  submitLabel,
  cancelHref,
  additional,
}: {
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
  action: Parameters<typeof ActionForm>[0]["action"];
  options: { vendor: Opt[]; costCenter: Opt[]; glCode: Opt[]; site: Opt[]; product: Opt[]; technician: Opt[]; service?: Opt[]; currency?: Opt[]; baseCurrency?: string };
  values: Record<string, unknown>;
  lines: Line[];
  submitLabel: string;
  /** Where Cancel goes: the list for a new order, the order page for an existing one. */
  cancelHref: string;
}) {
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : values[k] instanceof Date ? day(values[k] as Date) : String(values[k]));
  return (
    <ActionForm action={action} className="sd-form space-y-6" hideSubmit hideMessages>
      <div className={grid}>
        <Field label="Title" name="title">
          <Input name="title" defaultValue={v("title")} />
          <FieldError name="title" />
        </Field>
        <Field label="Vendor" name="vendorId">
          <Select name="vendorId" options={options.vendor} placeholder="— None —" defaultValue={v("vendorId")} />
        </Field>
        <Field label="Owner" name="ownerId" hint="Who sees the order through.">
          <Select name="ownerId" options={options.technician} placeholder="— None —" defaultValue={v("ownerId")} />
        </Field>
        <Field label="Currency" name="currency" hint="Other currencies are listed under Setup > Currencies.">
          {/* Phase 333: an order stored in the base currency's own code (one raised in a currency that
              later became the base) shows the base choice, not "not in this list"; its save keeps the code. */}
          <Select name="currency" options={options.currency ?? []} placeholder={`${options.baseCurrency ?? "Base"} (base currency)`} defaultValue={v("currency") === options.baseCurrency ? "" : v("currency")} />
          <FieldError name="currency" />
        </Field>
        <Field label="Deliver to site" name="siteId">
          <Select name="siteId" options={options.site} placeholder="— None —" defaultValue={v("siteId")} />
        </Field>
        <Field label="Cost centre" name="costCenterId">
          <Select name="costCenterId" options={options.costCenter} placeholder="— None —" defaultValue={v("costCenterId")} />
        </Field>
        <Field label="GL code" name="glCodeId">
          <Select name="glCodeId" options={options.glCode} placeholder="— None —" defaultValue={v("glCodeId")} />
        </Field>
        <Field label="Required by" name="requiredBy">
          <Input name="requiredBy" type="date" defaultValue={v("requiredBy")} />
          <FieldError name="requiredBy" />
        </Field>
        <Field label="Expected by" name="expectedAt">
          <Input name="expectedAt" type="date" defaultValue={v("expectedAt")} />
        </Field>
      </div>
      <fieldset>
        <legend className={heading}>Lines</legend>
        <p className="mb-2 text-xs text-slate-500">
          Choose a product to turn received items into assets. Leave the price empty to use the vendor&apos;s price (and its tax rate), else the item&apos;s cost. Empty rows are ignored.
        </p>
        {/* Phase 277: a row for every line the order has, with more on request (line-rows.tsx). */}
        <PurchaseLineRows lines={lines.map(asRow)} options={{ product: options.product, service: options.service, costCenter: options.costCenter, glCode: options.glCode }} />
      </fieldset>
      <fieldset>
        <legend className={heading}>Totals</legend>
        <div className={grid}>
          <Field label="Discount %" name="discountPercent">
            <Input name="discountPercent" inputMode="decimal" defaultValue={v("discountPercent")} />
            <FieldError name="discountPercent" />
          </Field>
          <Field label="Shipping cost" name="shippingCost">
            <Input name="shippingCost" inputMode="decimal" defaultValue={v("shippingCost")} />
            <FieldError name="shippingCost" />
          </Field>
          <Field label="Sales tax %" name="salesTaxPercent">
            <Input name="salesTaxPercent" inputMode="decimal" defaultValue={v("salesTaxPercent")} />
            <FieldError name="salesTaxPercent" />
          </Field>
          <Field label="Additional tax %" name="additionalTaxPercent">
            <Input name="additionalTaxPercent" inputMode="decimal" defaultValue={v("additionalTaxPercent")} />
            <FieldError name="additionalTaxPercent" />
          </Field>
          <Field label="Cost adjustment" name="costAdjustment" hint="Negative to reduce.">
            <Input name="costAdjustment" inputMode="decimal" defaultValue={v("costAdjustment")} />
            <FieldError name="costAdjustment" />
          </Field>
        </div>
      </fieldset>
      <fieldset>
        <legend className={heading}>Delivery and terms</legend>
        <div className={grid}>
          <Field label="Shipping address" name="shippingAddress">
            <Textarea name="shippingAddress" rows={2} defaultValue={v("shippingAddress")} />
          </Field>
          <Field label="Billing address" name="billingAddress">
            <Textarea name="billingAddress" rows={2} defaultValue={v("billingAddress")} />
          </Field>
          <Field label="Terms" name="terms">
            <Textarea name="terms" rows={2} defaultValue={v("terms")} />
          </Field>
          <Field label="Place" name="place">
            <Input name="place" defaultValue={v("place")} />
          </Field>
          <Field label="Signing authority" name="signingAuthority">
            <Input name="signingAuthority" defaultValue={v("signingAuthority")} />
          </Field>
          <Field label="Notes" name="notes">
            <Textarea name="notes" rows={3} defaultValue={v("notes")} />
          </Field>
        </div>
      </fieldset>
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
