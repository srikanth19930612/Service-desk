import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { db } from "@/lib/db";
import { periodLabel, vendorItemsFor } from "@/lib/purchases/vendor-items";
import { deleteVendorItemAction, saveVendorItemAction } from "../../vendor-item-actions";

const money = (v: unknown) => Number(v).toFixed(2);

/**
 * A product's or a service's vendors and their prices, as the reference's "Associated vendors";
 * `edit` is the row being changed (from ?vendorItem=), else the form adds one.
 */
export async function AssociatedVendors({ item, edit, base }: { item: { productId: string } | { serviceId: string }; edit?: string; base: string }) {
  const isProduct = "productId" in item;
  const [rows, vendors] = await Promise.all([vendorItemsFor(item), db.vendor.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })]);
  const editing = rows.find((r) => r.id === edit) ?? null;
  const vendorOptions = vendors.map((v) => ({ value: v.id, label: v.name }));
  // A vendor switched off since keeps its place in the form of its own row.
  if (editing && !vendorOptions.some((o) => o.value === editing.vendorId)) vendorOptions.push({ value: editing.vendorId, label: editing.vendor.name });
  const period = isProduct ? "Warranty" : "Service period";
  return (
    <section id="vendors" className="mt-6 space-y-3">
      <h2 className="text-[1rem] font-semibold text-sd-title">Associated vendors</h2>
      <Table head={["Vendor", "Price", "Tax %", period, ...(isProduct ? ["Maintenance vendor"] : []), "Comments", ""]} empty="No vendor prices yet. Orders use the cost above.">
        {rows.map((r) => (
          <tr key={r.id}>
            <Td>
              <Link href={`/admin/lookups/vendors/${r.vendorId}`} className="text-indigo-700 hover:underline">
                {r.vendor.name}
              </Link>
            </Td>
            <Td className="tabular-nums">{money(r.price)}</Td>
            <Td className="tabular-nums">{Number(r.taxRate)}</Td>
            <Td>{periodLabel(r.periodMonths)}</Td>
            {isProduct ? <Td>{r.maintenanceVendor?.name ?? "—"}</Td> : null}
            <Td className="max-w-[16rem] truncate">{r.comments ?? ""}</Td>
            <Td className="whitespace-nowrap text-right">
              <Link href={`${base}?vendorItem=${r.id}#vendors`} className="mr-2 text-sm text-indigo-700 hover:underline" aria-label={`Edit the price from ${r.vendor.name}`}>
                Edit
              </Link>
              <ConfirmButton action={deleteVendorItemAction.bind(null, r.id)} label="Remove" ariaLabel={`Remove ${r.vendor.name}`} variant="ghost" />
            </Td>
          </tr>
        ))}
      </Table>
      <Card className="p-4">
        <h3 className="mb-3 font-semibold">{editing ? `Change the price from ${editing.vendor.name}` : "Associate a vendor"}</h3>
        <ActionForm key={editing?.id ?? "new"} action={saveVendorItemAction.bind(null, editing?.id ?? null, item)} submitLabel={editing ? "Save price" : "Associate"} className="grid gap-3 sm:grid-cols-2">
          <Field label="Vendor" name="vendorId">
            <Select name="vendorId" options={vendorOptions} placeholder="— Choose —" defaultValue={editing?.vendorId ?? ""} required />
            <FieldError name="vendorId" />
          </Field>
          <Field label="Price" name="price" hint="In the base currency; orders in another currency convert it.">
            <Input name="price" inputMode="decimal" defaultValue={editing ? money(editing.price) : ""} required />
            <FieldError name="price" />
          </Field>
          <Field label="Tax rate %" name="taxRate">
            <Input name="taxRate" inputMode="decimal" defaultValue={editing ? String(Number(editing.taxRate)) : ""} />
            <FieldError name="taxRate" />
          </Field>
          <Field label={period} name="years">
            <div className="flex items-center gap-2">
              <div className="w-20">
                <Input name="years" type="number" min={0} max={100} aria-label={`${period} years`} defaultValue={editing ? Math.floor(editing.periodMonths / 12) : 0} />
              </div>
              <span className="text-sm text-slate-600">years</span>
              <div className="w-20">
                <Input id="months" name="months" type="number" min={0} max={11} aria-label={`${period} months`} defaultValue={editing ? editing.periodMonths % 12 : 0} />
              </div>
              <span className="text-sm text-slate-600">months</span>
            </div>
            <FieldError name="years" />
            <FieldError name="months" />
          </Field>
          {isProduct ? (
            <Field label="Maintenance vendor" name="maintenanceVendorId">
              <Select name="maintenanceVendorId" options={vendors.map((v) => ({ value: v.id, label: v.name }))} placeholder="— None —" defaultValue={editing?.maintenanceVendorId ?? ""} />
            </Field>
          ) : null}
          <Field label="Comments" name="comments">
            <Textarea name="comments" rows={2} maxLength={500} defaultValue={editing?.comments ?? ""} />
          </Field>
        </ActionForm>
        {editing ? (
          <Link href={`${base}#vendors`} className="mt-2 inline-block text-sm text-indigo-700 hover:underline">
            Cancel the change
          </Link>
        ) : null}
      </Card>
    </section>
  );
}

/** What a vendor sells, at what price; each links to its product or service. */
export async function VendorPriceList({ vendorId }: { vendorId: string }) {
  const rows = await vendorItemsFor({ vendorId });
  return (
    <section className="mt-6 space-y-3">
      <h2 className="text-[1rem] font-semibold text-sd-title">Products and services</h2>
      <p className="text-sm text-slate-600">Prices are added on each product or service.</p>
      <Table head={["Item", "Kind", "Price", "Tax %", "Warranty or service period"]} empty="No prices from this vendor.">
        {rows.map((r) => (
          <tr key={r.id}>
            <Td>
              <Link href={r.product ? `/admin/lookups/products/${r.product.id}#vendors` : `/admin/lookups/services/${r.service!.id}#vendors`} className="text-indigo-700 hover:underline">
                {r.product?.name ?? r.service?.name}
              </Link>
            </Td>
            <Td>{r.product ? "Product" : "Service"}</Td>
            <Td className="tabular-nums">{money(r.price)}</Td>
            <Td className="tabular-nums">{Number(r.taxRate)}</Td>
            <Td>{periodLabel(r.periodMonths)}</Td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
