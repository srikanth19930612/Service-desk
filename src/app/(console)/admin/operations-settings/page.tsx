import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { db } from "@/lib/db";
import { CURRENCIES } from "@/lib/money";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { saveSettingsForm } from "../request-settings/actions";

export default async function OperationsSettingsPage() {
  await requireAdmin("admin.assets");
  const s = await getSetting("operations");
  const costCenters = await db.costCenter.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const requestTemplates = await db.requestTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  // Default approvers: technicians allowed to approve purchases, and anyone already picked.
  const approvers = await db.user.findMany({
    where: { OR: [{ isActive: true, userType: "TECHNICIAN", roles: { some: { role: { permissions: { some: { module: "purchases", action: "approve" } } } } } }, { id: { in: s.poDefaultApproverIds } }] },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  return (
    <div className="space-y-6">
      <PageHeader title="Contract, purchase and project settings" description="Prefixes shown before each number, and the currency for amounts." />
      <Card className="p-5">
        <ActionForm action={saveSettingsForm.bind(null, "operations")}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Contract prefix" name="contractPrefix">
              <Input name="contractPrefix" defaultValue={s.contractPrefix} />
              <FieldError name="contractPrefix" />
            </Field>
            <Field label="Purchase order prefix" name="purchasePrefix">
              <Input name="purchasePrefix" defaultValue={s.purchasePrefix} />
              <FieldError name="purchasePrefix" />
            </Field>
            <Field label="Project prefix" name="projectPrefix">
              <Input name="projectPrefix" defaultValue={s.projectPrefix} />
              <FieldError name="projectPrefix" />
            </Field>
            <Field label="Currency" name="currency" hint="The base currency of purchase costs, order totals and contract values; other currencies and their rates are under Currencies.">
              <Select name="currency" defaultValue={s.currency} options={Object.entries(CURRENCIES).map(([value, label]) => ({ value, label: `${value} · ${label}` }))} />
              <FieldError name="currency" />
            </Field>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Field label="Request template for contract expiry" name="contractRequestTemplateId" hint="Used for the request raised before a contract ends.">
              <Select name="contractRequestTemplateId" options={requestTemplates.map((t) => ({ value: t.id, label: t.name }))} placeholder="— Plain service request —" defaultValue={s.contractRequestTemplateId ?? ""} />
            </Field>
          </div>
          <h2 className="mt-6 text-sm font-semibold text-slate-800">Purchase order default values</h2>
          <p className="mb-3 text-xs text-slate-500">Filled into every new purchase order; the values of a purchase order template take their place.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Sales tax %" name="poSalesTaxPercent">
              <Input name="poSalesTaxPercent" type="number" min={0} max={100} step="0.01" defaultValue={s.poSalesTaxPercent} />
              <FieldError name="poSalesTaxPercent" />
            </Field>
            <Field label="Cost centre" name="poCostCenterId">
              <Select name="poCostCenterId" options={costCenters.map((c) => ({ value: c.id, label: c.name }))} placeholder="— None —" defaultValue={s.poCostCenterId ?? ""} />
            </Field>
            <Field label="Signing authority" name="poSigningAuthority">
              <Input name="poSigningAuthority" defaultValue={s.poSigningAuthority ?? ""} />
            </Field>
            <Field label="Shipping address" name="poShippingAddress">
              <Textarea name="poShippingAddress" rows={3} defaultValue={s.poShippingAddress ?? ""} />
            </Field>
            <Field label="Billing address" name="poBillingAddress">
              <Textarea name="poBillingAddress" rows={3} defaultValue={s.poBillingAddress ?? ""} />
            </Field>
            <Field label="Remarks" name="poRemarks">
              <Textarea name="poRemarks" rows={3} defaultValue={s.poRemarks ?? ""} />
            </Field>
            <Field label="Terms and conditions" name="poTerms">
              <Textarea name="poTerms" rows={4} defaultValue={s.poTerms ?? ""} />
            </Field>
          </div>
          <div className="mt-4 space-y-2">
            <Checkbox name="poTaxShipping" label="Tax shipping (sales tax on the shipping cost too, for orders created from now on)" defaultChecked={s.poTaxShipping} />
            <fieldset className="rounded-md border border-slate-200 p-3">
              <legend className="px-1 text-sm font-medium text-slate-700">Approver(s)</legend>
              <p className="mb-2 text-xs text-slate-500">Asked first on every order, as their own step before the approval levels. The requester is never asked.</p>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                {approvers.map((u) => (
                  <Checkbox key={u.id} name="poDefaultApproverIds" value={u.id} label={u.name} defaultChecked={s.poDefaultApproverIds.includes(u.id)} />
                ))}
              </div>
            </fieldset>
            <Checkbox name="poOwnerApprover" label="PO owner as approver (the order's owner joins that first step)" defaultChecked={s.poOwnerApprover} />
            <Checkbox name="poApproverLimit" label="Enable PO approver limit (each technician's approval limit, set under Users)" defaultChecked={s.poApproverLimit} />
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
