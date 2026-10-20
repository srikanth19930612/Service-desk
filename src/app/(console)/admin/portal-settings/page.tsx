import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";

const SCOPES = [
  { value: "department", label: "People in their department" },
  { value: "site", label: "People at their site" },
  { value: "all", label: "Everyone" },
];
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { saveSettingsForm } from "../request-settings/actions";

export default async function PortalSettingsPage() {
  await requireAdmin("admin.portal");
  const [portal, survey, solutions] = await Promise.all([getSetting("portal"), getSetting("survey"), getSetting("solutions")]);
  return (
    <div className="space-y-8">
      <PageHeader title="Portal settings" description="What requesters can do in the self-service portal, the knowledge base, and the satisfaction survey." />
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
          <Checkbox name="allowOnBehalf" label="Requesters can raise requests for other people" defaultChecked={portal.allowOnBehalf} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Raise requests on behalf of" name="onBehalfScope">
              <Select name="onBehalfScope" defaultValue={portal.onBehalfScope} options={SCOPES} />
            </Field>
            <Field label="Cancelling" name="cancelMode">
              <Select
                name="cancelMode"
                defaultValue={portal.cancelMode}
                options={[
                  { value: "direct", label: "Requesters cancel directly" },
                  { value: "request", label: "Requesters ask the technician to cancel" },
                ]}
              />
            </Field>
            <Field label="Requesters edit their open requests" name="editOwn">
              <Select
                name="editOwn"
                defaultValue={portal.editOwn}
                options={[
                  { value: "none", label: "No" },
                  { value: "incident", label: "Incidents only" },
                  { value: "service", label: "Service requests only" },
                  { value: "both", label: "Incidents and service requests" },
                ]}
              />
            </Field>
          </div>
          <Checkbox name="allowRecipients" label="Requesters can add people to keep informed when they reply" defaultChecked={portal.allowRecipients} />
          <Field label="People they can add" name="recipientScope">
            <Select name="recipientScope" defaultValue={portal.recipientScope} options={SCOPES} />
          </Field>
          <Checkbox name="requesterReminders" label="Requesters can set reminders on their requests" defaultChecked={portal.requesterReminders} />
          <Checkbox name="hideDefaultTemplate" label="Do not show the default template to requesters" defaultChecked={portal.hideDefaultTemplate} />
          <Checkbox name="allowProfileEdit" label="People can edit their own phone, mobile and job title" defaultChecked={portal.allowProfileEdit} />
          <Checkbox name="showCosts" label="Show service costs to requesters in the catalog" defaultChecked={portal.showCosts} />
          <Checkbox name="showCostsToApprovers" label="Show service costs to approvers" defaultChecked={portal.showCostsToApprovers} />
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Portal search looks in</legend>
            <input type="hidden" name="searchModules" value="" />
            <div className="mt-1 flex flex-wrap gap-4 text-sm">
              {(
                [
                  ["announcements", "Announcements"],
                  ["solutions", "Solutions"],
                  ["templates", "Request templates"],
                  ["requests", "Their own requests"],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="checkbox" name="searchModules" value={value} defaultChecked={portal.searchModules.includes(value)} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Portal navigation (Home always shows)</legend>
            <input type="hidden" name="navTabs" value="" />
            <div className="mt-1 flex flex-wrap gap-4 text-sm">
              {(
                [
                  ["catalog", "Catalog"],
                  ["requests", "Requests"],
                  ["assets", "Assets"],
                  ["solutions", "Solutions"],
                  ["announcements", "Announcements"],
                  ["reminders", "Reminders"],
                  ["approvals", "Approvals"],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="checkbox" name="navTabs" value={value} defaultChecked={portal.navTabs.includes(value)} />
                  {label}
                </label>
              ))}
            </div>
            <p className="mt-1 text-[0.8rem] text-sd-muted">
              {
                "Tabs appear in the requester's module rail. Announcements, Reminders and the extra links sit under More. Solutions also needs the knowledge base switch below, Reminders the reminders switch above, and Approvals also shows whenever the person has approvals waiting."
              }
            </p>
          </fieldset>
          <Field label="Extra navigation links" name="navLinks" hint='One per line, as "Label | https://example.com". They appear under More in the rail.'>
            <Textarea name="navLinks" rows={3} defaultValue={portal.navLinks} />
            <FieldError name="navLinks" />
          </Field>
          <Field label="Footer text" name="footerText" hint="Shown under every portal page; empty for no footer.">
            <Input name="footerText" defaultValue={portal.footerText} maxLength={500} />
          </Field>
          <Field label="Footer links" name="footerLinks" hint='One per line, as "Label | https://example.com".'>
            <Textarea name="footerLinks" rows={3} defaultValue={portal.footerLinks} />
            <FieldError name="footerLinks" />
          </Field>
          <Checkbox
            name="showDepartmentRequests"
            label="Requesters can read requests raised in their department (they cannot reply, close or cancel them; internal notes stay hidden)"
            defaultChecked={portal.showDepartmentRequests}
          />
        </ActionForm>
      </Card>
      <Card className="p-5">
        <h2 className="mb-4 font-semibold">Knowledge base</h2>
        <ActionForm action={saveSettingsForm.bind(null, "solutions")}>
          <Checkbox name="requireApproval" label="New and changed articles need approval before they are published" defaultChecked={solutions.requireApproval} />
          <Checkbox name="portalSearch" label="Requesters can search and read public articles in the portal" defaultChecked={solutions.portalSearch} />
          <Checkbox name="approveOwn" label="Approvers may approve their own articles" defaultChecked={solutions.approveOwn} />
          <Checkbox name="suggestOnRequestForm" label="Suggest matching solutions on the new request forms" defaultChecked={solutions.suggestOnRequestForm} />
          <Field label="Review new articles after (months, 0 = no review date)" name="reviewMonths">
            <Input name="reviewMonths" type="number" min={0} max={60} defaultValue={solutions.reviewMonths} className="w-32" />
            <FieldError name="reviewMonths" />
          </Field>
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
