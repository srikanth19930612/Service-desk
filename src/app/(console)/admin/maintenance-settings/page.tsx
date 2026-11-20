import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { MAINTENANCE_KIND_LABEL } from "@/lib/maintenance/list";
import { maintenanceNumbering } from "@/lib/maintenance/numbering";
import { lowestNext, MAX_REQUEST_NUMBER } from "@/lib/requests/request-numbering";
import { getSetting } from "@/lib/settings";
import { saveMaintenanceIds } from "./actions";

const KINDS = [
  { kind: "REQUEST", prefix: "requestPrefix", next: "requestNext" },
  { kind: "CHANGE", prefix: "changePrefix", next: "changeNext" },
  { kind: "TASK", prefix: "taskPrefix", next: "taskNext" },
] as const;

/** Phase 255: Setup > Maintenance settings, the reference's Maintenance Management > Configuration. */
export default async function MaintenanceSettingsPage() {
  await requireAdmin("admin.helpdesk");
  const [settings, numbering] = await Promise.all([getSetting("maintenance"), maintenanceNumbering()]);
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Maintenance settings" description="The IDs of preventive maintenance schedules: each kind's prefix, and the number its next schedule gets." />
      <Card className="p-5">
        <h2 className="mb-1 font-semibold">Maintenance ID settings</h2>
        <p className="mb-4 text-[0.8125rem] text-slate-600">Numbers only move forward, so no two schedules of a kind share one. A new prefix shows on every schedule of its kind, old ones too.</p>
        <ActionForm action={saveMaintenanceIds}>
          {KINDS.map((k) => {
            const n = numbering[k.kind];
            return (
              <fieldset key={k.kind} className="grid gap-4 rounded-md border border-slate-200 p-3 sm:grid-cols-2">
                <legend className="px-1 text-sm font-medium text-slate-700">{MAINTENANCE_KIND_LABEL[k.kind]} maintenance</legend>
                <Field label={`${MAINTENANCE_KIND_LABEL[k.kind]} maintenance ID prefix`} name={k.prefix}>
                  <Input name={k.prefix} defaultValue={settings[k.prefix]} maxLength={10} className="w-32 font-mono" />
                  <FieldError name={k.prefix} />
                </Field>
                <Field label={`${MAINTENANCE_KIND_LABEL[k.kind]} maintenance ID starts from`} name={k.next} hint={`${lowestNext(n.next, n.highestUsed)} or higher.`}>
                  <Input name={k.next} type="number" step={1} max={MAX_REQUEST_NUMBER} defaultValue={n.next} className="w-40" />
                  <FieldError name={k.next} />
                </Field>
              </fieldset>
            );
          })}
        </ActionForm>
      </Card>
      <p className="text-xs text-slate-500">Dates in maintenance follow each person&apos;s own date format (My account), as everywhere else.</p>
    </div>
  );
}
