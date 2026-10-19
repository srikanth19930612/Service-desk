import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { saveSettingsForm } from "../request-settings/actions";

export default async function ItsmSettingsPage() {
  await requireAdmin("admin.helpdesk");
  const itsm = await getSetting("itsm");

  return (
    <div className="space-y-8">
      <PageHeader title="Problem, change and release settings" description="Numbering, closing rules, CAB decisions and freeze windows." />
      <Card className="p-5">
        <ActionForm action={saveSettingsForm.bind(null, "itsm")}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Problem prefix" name="problemPrefix">
              <Input name="problemPrefix" defaultValue={itsm.problemPrefix} />
              <FieldError name="problemPrefix" />
            </Field>
            <Field label="Change prefix" name="changePrefix">
              <Input name="changePrefix" defaultValue={itsm.changePrefix} />
              <FieldError name="changePrefix" />
            </Field>
            <Field label="Release prefix" name="releasePrefix">
              <Input name="releasePrefix" defaultValue={itsm.releasePrefix} />
              <FieldError name="releasePrefix" />
            </Field>
          </div>
          <Checkbox
            name="problemRequireRootCause"
            label="A problem needs a root cause and a resolution before it is resolved or closed"
            defaultChecked={itsm.problemRequireRootCause}
          />
          <Checkbox name="problemRequireClosureCode" label="A problem needs a closure code before it is closed" defaultChecked={itsm.problemRequireClosureCode} />
          <Checkbox name="changeRequireClosureCode" label="A change needs a closure code before it is completed" defaultChecked={itsm.changeRequireClosureCode} />
          <Checkbox name="lockClosedChanges" label="Block tasks, notes and time on a closed change" defaultChecked={itsm.lockClosedChanges} />
          <Checkbox name="releaseRequireClosureCode" label="A release needs a closure code before it is completed" defaultChecked={itsm.releaseRequireClosureCode} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="CAB decision" name="cabRule">
              <Select
                name="cabRule"
                options={[
                  { value: "ALL", label: "Every CAB member must approve" },
                  { value: "ANY", label: "The first decision counts" },
                ]}
                defaultValue={itsm.cabRule}
              />
            </Field>
            <Field label="Changes scheduled in a freeze window" name="freezeBehaviour" hint="Emergency changes are never blocked.">
              <Select
                name="freezeBehaviour"
                options={[
                  { value: "WARN", label: "Warn, but allow" },
                  { value: "BLOCK", label: "Block the schedule" },
                ]}
                defaultValue={itsm.freezeBehaviour}
              />
            </Field>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
