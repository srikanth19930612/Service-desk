import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { saveSettingsForm } from "../request-settings/actions";

export default async function OperationsSettingsPage() {
  await requireAdmin("admin.assets");
  const s = await getSetting("operations");
  return (
    <div className="space-y-6">
      <PageHeader title="Contract, purchase and project numbers" description="Prefixes shown before each number." />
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
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
