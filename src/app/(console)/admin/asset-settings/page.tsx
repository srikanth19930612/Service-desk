import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { saveSettingsForm } from "../request-settings/actions";

export default async function AssetSettingsPage() {
  await requireAdmin("admin.assets");
  const s = await getSetting("assets");
  return (
    <div className="space-y-6">
      <PageHeader title="Asset settings" description="Tags, acknowledgements and loans." />
      <Card className="p-5">
        <ActionForm action={saveSettingsForm.bind(null, "assets")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tag prefix" name="tagPrefix" hint="New assets without a tag get this prefix and the next number.">
              <Input name="tagPrefix" defaultValue={s.tagPrefix} />
              <FieldError name="tagPrefix" />
            </Field>
            <Field label="Default loan length (days)" name="loanDays">
              <Input name="loanDays" type="number" min={1} max={365} defaultValue={s.loanDays} />
              <FieldError name="loanDays" />
            </Field>
          </div>
          <Checkbox name="askAcknowledgement" label="Ask people to confirm they received assets assigned to them" defaultChecked={s.askAcknowledgement} />
          <Checkbox name="loanOnlyLoanable" label="Lend only assets marked as loanable" defaultChecked={s.loanOnlyLoanable} />
          <p className="text-[0.8667rem] text-sd-muted">
            Reminders before warranties and licences end, and the other asset emails, are set in{" "}
            <Link href="/admin/notifications?module=asset" className="text-indigo-700 hover:underline">
              Notification rules
            </Link>
            .
          </p>
        </ActionForm>
      </Card>
    </div>
  );
}
