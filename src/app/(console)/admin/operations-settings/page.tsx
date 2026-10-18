import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { CURRENCIES } from "@/lib/money";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { saveSettingsForm } from "../request-settings/actions";

export default async function OperationsSettingsPage() {
  await requireAdmin("admin.assets");
  const s = await getSetting("operations");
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
            <Field label="Currency" name="currency" hint="Used for purchase costs, order totals and contract values.">
              <Select name="currency" defaultValue={s.currency} options={Object.entries(CURRENCIES).map(([value, label]) => ({ value, label: `${value} · ${label}` }))} />
              <FieldError name="currency" />
            </Field>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
