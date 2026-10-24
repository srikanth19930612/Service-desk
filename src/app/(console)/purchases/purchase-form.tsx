import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormFooter } from "@/components/screens";
import { ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { PURCHASE_LINE_ROWS } from "@/lib/purchases/service";

type Opt = { value: string; label: string };
type Line = { productId: string | null; serviceId?: string | null; description: string; quantity: number; unitPrice: unknown; partNumber?: string | null; taxRate?: unknown; costCenterId?: string | null; glCodeId?: string | null };
const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const cell = "block w-full rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem]";
// Two columns of side-labelled fields under section headings, as on the reference forms.
const grid = "grid gap-x-8 gap-y-3 lg:grid-cols-2";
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
  const rows = Array.from({ length: PURCHASE_LINE_ROWS }, (_, i) => lines[i] ?? null);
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
          <Select name="currency" options={options.currency ?? []} placeholder={`${options.baseCurrency ?? "Base"} (base currency)`} defaultValue={v("currency")} />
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
        <div className="overflow-x-auto rounded border border-sd-border bg-white">
          <table className="min-w-full text-[0.8667rem]">
            <thead className="border-b border-sd-border bg-sd-canvas text-left text-xs font-semibold text-sd-muted">
              <tr>
                <th className="px-2 py-2">Product</th>
                <th className="px-2 py-2">Description</th>
                <th className="w-28 px-2 py-2">Part no.</th>
                <th className="w-24 px-2 py-2">Quantity</th>
                <th className="w-32 px-2 py-2">Unit price</th>
                <th className="w-24 px-2 py-2">Tax %</th>
                <th className="w-36 px-2 py-2">Cost centre</th>
                <th className="w-36 px-2 py-2">GL code</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l, i) => (
                <tr key={i}>
                  <td className="px-2 py-1">
                    <select name={`line_product_${i}`} aria-label={`Line ${i + 1} product`} defaultValue={l?.serviceId ? `service:${l.serviceId}` : (l?.productId ?? "")} className={cell}>
                      <option value="">— Not an asset —</option>
                      <optgroup label="Products">
                        {options.product.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </optgroup>
                      {options.service?.length ? (
                        <optgroup label="Services">
                          {options.service.map((p) => (
                            <option key={p.value} value={`service:${p.value}`}>
                              {p.label}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                    </select>
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_desc_${i}`} aria-label={`Line ${i + 1} description`} defaultValue={l?.description ?? ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_part_${i}`} aria-label={`Line ${i + 1} part number`} defaultValue={l?.partNumber ?? ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_qty_${i}`} aria-label={`Line ${i + 1} quantity`} type="number" min={1} defaultValue={l ? l.quantity : ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_price_${i}`} aria-label={`Line ${i + 1} unit price`} inputMode="decimal" defaultValue={l ? String(l.unitPrice) : ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_tax_${i}`} aria-label={`Line ${i + 1} tax rate`} inputMode="decimal" defaultValue={l && l.taxRate !== undefined && Number(l.taxRate) ? String(l.taxRate) : ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <select name={`line_cc_${i}`} aria-label={`Line ${i + 1} cost centre`} defaultValue={l?.costCenterId ?? ""} className={cell}>
                      <option value="">— Same as the order —</option>
                      {options.costCenter.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1">
                    <select name={`line_gl_${i}`} aria-label={`Line ${i + 1} GL code`} defaultValue={l?.glCodeId ?? ""} className={cell}>
                      <option value="">— Same as the order —</option>
                      {options.glCode.map((g) => (
                        <option key={g.value} value={g.value}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
