import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { saveSettingsForm } from "../request-settings/actions";

export default async function PortalSettingsPage() {
  await requireAdmin("admin.portal");
  const [portal, survey] = await Promise.all([getSetting("portal"), getSetting("survey")]);
  return (
    <div className="space-y-8">
      <PageHeader title="Portal settings" description="What requesters can do in the self-service portal, and the satisfaction survey." />
      <Card className="p-5">
        <h2 className="mb-4 font-semibold">Self-service portal</h2>
        <ActionForm action={saveSettingsForm.bind(null, "portal")}>
          <Field label="Welcome text" name="welcomeText">
            <Input name="welcomeText" defaultValue={portal.welcomeText} />
            <FieldError name="welcomeText" />
          </Field>
          <Checkbox name="allowClose" label="Requesters can confirm a fix and close their resolved requests" defaultChecked={portal.allowClose} />
          <Checkbox name="allowCancel" label="Requesters can cancel their open requests" defaultChecked={portal.allowCancel} />
          <Checkbox name="showApprovals" label="Show approval progress to requesters" defaultChecked={portal.showApprovals} />
          <Checkbox name="allowOnBehalf" label="Requesters can raise requests for colleagues in their department" defaultChecked={portal.allowOnBehalf} />
          <Checkbox name="showCosts" label="Show service costs in the catalog" defaultChecked={portal.showCosts} />
        </ActionForm>
      </Card>
      <Card className="p-5">
        <h2 className="mb-4 font-semibold">Satisfaction survey</h2>
        <ActionForm action={saveSettingsForm.bind(null, "survey")}>
          <Checkbox name="enabled" label="Email a survey when a request is resolved or closed" defaultChecked={survey.enabled} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Send for every Nth completed request of a requester" name="everyNth" hint="1 = every request.">
              <Input name="everyNth" type="number" min={1} max={100} defaultValue={survey.everyNth} />
              <FieldError name="everyNth" />
            </Field>
            <Field label="Link valid for (days)" name="validDays">
              <Input name="validDays" type="number" min={1} max={90} defaultValue={survey.validDays} />
              <FieldError name="validDays" />
            </Field>
          </div>
          <Field label="Introduction" name="intro">
            <Textarea name="intro" rows={2} defaultValue={survey.intro} />
            <FieldError name="intro" />
          </Field>
          <Field label="Thank-you message" name="thanks">
            <Textarea name="thanks" rows={2} defaultValue={survey.thanks} />
            <FieldError name="thanks" />
          </Field>
        </ActionForm>
      </Card>
    </div>
  );
}
