import { ActionForm, FieldError } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { PURCHASE_LINE_ROWS } from "@/lib/purchases/service";

type Opt = { value: string; label: string };
type Line = { productId: string | null; description: string; quantity: number; unitPrice: unknown };
const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const cell = "block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm";

export function PurchaseForm({
  action,
  options,
  values,
  lines,
  submitLabel,
  additional,
}: {
  /** Additional fields (RecordFieldInputs), shown at the end of the form. */
  additional?: React.ReactNode;
  action: Parameters<typeof ActionForm>[0]["action"];
  options: { vendor: Opt[]; costCenter: Opt[]; glCode: Opt[]; site: Opt[]; product: Opt[] };
  values: Record<string, unknown>;
  lines: Line[];
  submitLabel: string;
}) {
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : values[k] instanceof Date ? day(values[k] as Date) : String(values[k]));
  const rows = Array.from({ length: PURCHASE_LINE_ROWS }, (_, i) => lines[i] ?? null);
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="max-w-5xl space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Title" name="title">
          <Input name="title" defaultValue={v("title")} />
          <FieldError name="title" />
        </Field>
        <Field label="Vendor" name="vendorId">
          <Select name="vendorId" options={options.vendor} placeholder="— None —" defaultValue={v("vendorId")} />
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
        <Field label="Expected by" name="expectedAt">
          <Input name="expectedAt" type="date" defaultValue={v("expectedAt")} />
        </Field>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Lines</legend>
        <p className="mb-2 text-xs text-slate-500">Choose a product to turn received items into assets. Empty rows are ignored.</p>
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="px-2 py-2">Product</th>
                <th className="px-2 py-2">Description</th>
                <th className="w-24 px-2 py-2">Quantity</th>
                <th className="w-32 px-2 py-2">Unit price</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l, i) => (
                <tr key={i}>
                  <td className="px-2 py-1">
                    <select name={`line_product_${i}`} aria-label={`Line ${i + 1} product`} defaultValue={l?.productId ?? ""} className={cell}>
                      <option value="">— Not an asset —</option>
                      {options.product.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_desc_${i}`} aria-label={`Line ${i + 1} description`} defaultValue={l?.description ?? ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_qty_${i}`} aria-label={`Line ${i + 1} quantity`} type="number" min={1} defaultValue={l ? l.quantity : ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_price_${i}`} aria-label={`Line ${i + 1} unit price`} inputMode="decimal" defaultValue={l ? String(l.unitPrice) : ""} className={cell} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>
      <Field label="Notes" name="notes">
        <Textarea name="notes" rows={3} defaultValue={v("notes")} />
      </Field>
      {additional}
    </ActionForm>
  );
}
