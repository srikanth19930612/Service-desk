import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { nextSolutionNumber } from "@/lib/solutions/service";
import { saveSolutionConfig } from "./actions";

/** Setup > Solution configuration: the reference's Solution Management > Configuration. */
export default async function SolutionSettingsPage() {
  await requireAdmin("admin.portal");
  const [s, next] = await Promise.all([getSetting("solutions"), nextSolutionNumber()]);
  return (
    <div className="space-y-6">
      <PageHeader title="Solution configuration" description="How solutions are numbered, suggested, approved and shown to requesters." />
      <Card className="p-5">
        <ActionForm action={saveSolutionConfig} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Solution ID prefix" name="prefix" hint='Shown before every number, e.g. "SOL-" gives SOL-4.'>
              <Input name="prefix" defaultValue={s.prefix} maxLength={9} className="w-40" />
              <FieldError name="prefix" />
            </Field>
            <Field label="Starting solution ID" name="startNumber" hint="The number the next new solution gets. It can only go up, never below a number already used.">
              <Input name="startNumber" type="number" min={1} defaultValue={next} className="w-40" />
              <FieldError name="startNumber" />
            </Field>
          </div>
          <div className="space-y-2">
            <Checkbox name="approveOwn" label="Allow solution approvers to approve their own solutions" defaultChecked={s.approveOwn} />
            <Checkbox name="approvedOnlySuggestions" label="Show only approved solutions in the suggested solutions list and the resolution for technicians" defaultChecked={s.approvedOnlySuggestions} />
            <Checkbox name="hideSuggestions" label="Do not show suggested solutions on the new or edit request page" defaultChecked={!s.suggestOnRequestForm} />
            <Checkbox name="noRequesterComments" label="Do not allow requesters to add or edit comments for the solution" defaultChecked={!s.requesterComments} />
            <Checkbox name="hideFromRequesters" label="Do not show the Solutions module to requesters" defaultChecked={!s.portalSearch} />
            <Checkbox name="versioning" label="Enable solution versioning (keep each published state as a version that can be compared and restored)" defaultChecked={s.versioning} />
          </div>
          <fieldset className="space-y-2 border-t border-sd-border pt-4">
            <legend className="text-[0.8667rem] font-medium text-sd-text">Approval and review</legend>
            <Checkbox name="requireApproval" label="New and changed solutions need approval before they are published" defaultChecked={s.requireApproval} />
            <Field label="Review new solutions after (months, 0 = no review date)" name="reviewMonths">
              <Input name="reviewMonths" type="number" min={0} max={60} defaultValue={s.reviewMonths} className="w-32" />
              <FieldError name="reviewMonths" />
            </Field>
          </fieldset>
        </ActionForm>
      </Card>
    </div>
  );
}
