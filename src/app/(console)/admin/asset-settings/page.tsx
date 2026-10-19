import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { saveSettingsForm } from "../request-settings/actions";

export default async function AssetSettingsPage() {
  await requireAdmin("admin.assets");
  const [s, technicians] = await Promise.all([
    getSetting("assets"),
    db.user.findMany({ where: { isActive: true, userType: "TECHNICIAN" }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true }, take: 1000 }),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader title="Asset settings" description="Tags, acknowledgements, loans and expiry reminders." />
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
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Remind before warranties and licences end (days, 0 = never)" name="expiryReminderDays" hint="One email a day at most, once per end date.">
              <Input name="expiryReminderDays" type="number" min={0} max={365} defaultValue={s.expiryReminderDays} />
              <FieldError name="expiryReminderDays" />
            </Field>
            <Field label="Send reminders to" name="expiryNotifyUserIds" hint="None chosen: everyone who administers assets.">
              <select
                id="expiryNotifyUserIds"
                name="expiryNotifyUserIds"
                multiple
                defaultValue={s.expiryNotifyUserIds}
                className="mt-1 block h-28 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
              >
                {technicians.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.email})
                  </option>
                ))}
              </select>
              <FieldError name="expiryNotifyUserIds" />
            </Field>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
