import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { PEOPLE_SCOPES } from "@/lib/portal-scope";
import { PORTAL_WORDS, type PortalWord } from "@/lib/portal-words";

// Phase 254: the reference's six choices (users include technicians).
const SCOPES = Object.entries(PEOPLE_SCOPES).map(([value, label]) => ({ value, label }));
// Phase 503: the words of the portal an administrator may replace: the box's name and its longest text.
const WORDS: [PortalWord, string, number][] = [
  ["issueQuestion", "Issue card: question", 60],
  ["issueLabel", "Issue card: name", 40],
  ["serviceQuestion", "Service card: question", 60],
  ["serviceLabel", "Service card: name", 40],
  ["knowledgeQuestion", "Knowledge card: question", 60],
  ["knowledgeLabel", "Knowledge card: name", 40],
  ["devicesQuestion", "Devices card: question", 60],
  ["devicesLabel", "Devices card: name", 40],
  ["signInText", "Text on the sign-in page", 200],
  ["thanksText", "Note after a request is sent", 300],
];
import { requireAdmin } from "@/lib/auth/session";
import { CheckList } from "@/components/check-list";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { saveSettingsForm } from "../request-settings/actions";

export default async function PortalSettingsPage() {
  await requireAdmin("admin.portal");
  const portal = await getSetting("portal");
  const [survey, technicians, groups] = await Promise.all([
    getSetting("survey"),
    // Phase 399: the escalation contacts to choose from (and any picked before who is now inactive).
    db.user.findMany({ where: { userType: "TECHNICIAN", OR: [{ isActive: true }, { id: { in: portal.escalationUserIds } }] }, orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true, reportingToId: true }, take: 1000 }),
    db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
  ]);
  // Phase 447: escalations stop at a technician with nobody above them.
  const unmanaged = technicians.filter((t) => t.isActive && !t.reportingToId).map((t) => t.name);
  return (
    <div className="space-y-8">
      <PageHeader title="Portal settings" description="What requesters can do in the self-service portal, the knowledge base, and the satisfaction survey." />
      <Card className="p-5">
        <h2 className="mb-4 font-semibold">Self-service portal</h2>
        <ActionForm action={saveSettingsForm.bind(null, "portal")}>
          <Field label="Portal title" name="title" hint="Shown in the portal's top bar with the instance logo. Leave it blank to use the instance name.">
            <Input name="title" defaultValue={portal.title} maxLength={80} />
            <FieldError name="title" />
          </Field>
          <Field label="Welcome text" name="welcomeText">
            <Input name="welcomeText" defaultValue={portal.welcomeText} />
            <FieldError name="welcomeText" />
          </Field>
          <fieldset className="space-y-3 rounded border border-sd-border p-3" data-portal-words>
            <legend className="px-1 text-sm font-medium text-slate-700">Words on the portal</legend>
            <p className="text-[0.8rem] text-sd-muted">Leave a box blank to use the standard words shown in it. In the note after a request is sent, {"{number}"} stands for the request&apos;s number.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {WORDS.map(([key, label, max]) => (
                <div key={key} className={max > 60 ? "sm:col-span-2" : undefined}>
                  <Field label={label} name={key}>
                    <Input name={key} defaultValue={portal[key]} placeholder={PORTAL_WORDS[key]} maxLength={max} />
                    <FieldError name={key} />
                  </Field>
                </div>
              ))}
            </div>
          </fieldset>
          <Checkbox name="allowClose" label="Requesters can confirm a fix and close their resolved requests" defaultChecked={portal.allowClose} />
          <Checkbox name="allowCancel" label="Requesters can cancel their open requests" defaultChecked={portal.allowCancel} />
          <Checkbox name="showApprovals" label="Show approval progress to requesters" defaultChecked={portal.showApprovals} />
          <Checkbox name="allowOnBehalf" label="Requesters can raise requests for other people" defaultChecked={portal.allowOnBehalf} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Raise requests on behalf of" name="onBehalfScope" hint="People of another customer are never listed, whichever you pick.">
              <Select name="onBehalfScope" defaultValue={portal.onBehalfScope} options={SCOPES} />
              <FieldError name="onBehalfScope" />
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
          {/* Phase 399: requester escalations (the portal request page's Escalation tab). Phase 400: a
              technician's own escalation (the console request page) goes to the same people. */}
          <fieldset className="space-y-2 rounded border border-sd-border p-3" data-escalation-settings>
            <legend className="px-1 text-sm font-medium text-slate-700">Escalations</legend>
            <Checkbox name="allowEscalate" label="Requesters can escalate their open requests, giving a reason" defaultChecked={portal.allowEscalate} />
            <Checkbox name="escalateToManager" label="Send escalations to the technician's manager (Reports to, on the technician's own page)" defaultChecked={portal.escalateToManager} />
            <Checkbox name="escalateTransfer" label="Assign the request to that manager too" defaultChecked={portal.escalateTransfer} />
            {portal.escalateToManager && unmanaged.length ? (
              <p className="text-[0.8rem] text-sd-muted" data-unmanaged>
                No manager set for {unmanaged.slice(0, 10).join(", ")}
                {unmanaged.length > 10 ? ` and ${unmanaged.length - 10} more` : ""}. Their escalations go only to the contacts and the group below. Choose Reports to on each person&apos;s page in Setup &gt; Users.
              </p>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Escalation contacts" name="escalationUserIds" id="escalationUserIds" hint="Technicians who get every escalation, a requester's or a technician's.">
                <CheckList
                  id="escalationUserIds"
                  name="escalationUserIds"
                  label="Escalation contacts"
                  options={technicians.map((t) => ({ value: t.id, label: t.isActive ? t.name : `${t.name} (inactive)` }))}
                  defaultValue={portal.escalationUserIds}
                  empty="No technicians yet."
                />
                <FieldError name="escalationUserIds" />
              </Field>
              <Field label="Escalation group" name="escalationGroupId" id="escalationGroupId" hint="A technician group that gets every escalation too: its email, else its active members.">
                <Select
                  id="escalationGroupId"
                  name="escalationGroupId"
                  defaultValue={portal.escalationGroupId}
                  options={[{ value: "", label: "None" }, ...groups.map((g) => ({ value: g.id, label: g.isActive ? g.name : `${g.name} (inactive)` }))]}
                />
                <FieldError name="escalationGroupId" />
              </Field>
            </div>
            <p className="text-[0.8rem] text-sd-muted">
              {"A requester's escalation goes to the assigned technician's manager (when ticked) and to these contacts. With none of them set up or active, it goes to the request's technician, else its group. Requesters are never mailed about it; they see it on the request's Escalation tab. A technician's own escalation (Escalate, on the request page) goes to the same manager, these contacts and anyone they pick. Each mail carries the whole conversation. When the manager cannot deal with it, they pass it to their own manager from the request page, and so on up; a manager on leave is passed over."}
            </p>
          </fieldset>
          <Checkbox name="allowRecipients" label="Requesters can add people to keep informed when they reply" defaultChecked={portal.allowRecipients} />
          <Field label="People they can add" name="recipientScope" hint="People of another customer are never listed, whichever you pick.">
            <Select name="recipientScope" defaultValue={portal.recipientScope} options={SCOPES} />
            <FieldError name="recipientScope" />
          </Field>
          <Checkbox name="requesterReminders" label="Requesters can set reminders on their requests" defaultChecked={portal.requesterReminders} />
          <Checkbox name="hideDefaultTemplate" label="Do not show the default template to requesters" defaultChecked={portal.hideDefaultTemplate} />
          <Checkbox name="emailAssets" label="Automatically include the assets of the requester when a request is created through email" defaultChecked={portal.emailAssets} />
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
                  ["dashboard", "Dashboard"],
                  ["catalog", "Catalog"],
                  ["requests", "Requests"],
                  ["changes", "Changes"],
                  ["projects", "Projects"],
                  ["contracts", "Contracts"],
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
                "Tabs appear in the requester's tab row, followed by the extra links. Dashboard shows each person their own request figures, and is off until ticked. Changes is off until ticked too, and then shows only to requesters allowed to raise changes (a box on their own form in Setup > Users) and to people who have raised one. Projects is off until ticked as well, and then shows only to requesters who are an active member of a project, with what their project role lets them view. Contracts is off until ticked too: it then shows a customer's running service contracts and visits, without prices or internal notes, to the people ticked under Who sees all of the company's requests on the customer's page. Solutions also needs the knowledge base switch below, Reminders the reminders switch above, and Approvals also shows whenever the person has approvals waiting."
              }
            </p>
          </fieldset>
          <Field label="Extra navigation links" name="navLinks" hint='One per line, as "Label | https://example.com". They appear at the end of the tab row.'>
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
          <p className="text-[0.8rem] text-sd-muted">
            {"For one requester, the choice under Requests they may view in the portal on their own page (Setup > Requesters), when set, takes the place of this switch."}
          </p>
        </ActionForm>
      </Card>
      <p className="text-[0.8667rem] text-sd-muted">
        The knowledge base (numbering, suggestions, approval, what requesters see) is set under{" "}
        <a href="/admin/solution-settings" className="text-indigo-700 hover:underline">
          Solution configuration
        </a>
        .
      </p>
      <Card className="p-5">
        <h2 className="mb-4 font-semibold">Satisfaction survey</h2>
        <ActionForm action={saveSettingsForm.bind(null, "survey")}>
          <Checkbox name="enabled" label="Email the requester for feedback when a request is finished" defaultChecked={survey.enabled} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="When to send it" name="sendWhen" hint="Once per request, in the same email conversation.">
              <Select
                name="sendWhen"
                defaultValue={survey.sendWhen}
                options={[
                  { value: "CLOSED", label: "When the request is closed" },
                  { value: "RESOLVED", label: "Already when it is resolved" },
                ]}
              />
              <FieldError name="sendWhen" />
            </Field>
            <Field label="Send a survey" name="schedule">
              <Select
                name="schedule"
                defaultValue={survey.schedule}
                options={[
                  { value: "EVERY", label: "Every time a request is completed" },
                  { value: "NTH_ALL", label: "After every N requests completed" },
                  { value: "NTH_REQUESTER", label: "After every N requests of a requester completed" },
                ]}
              />
              <FieldError name="schedule" />
            </Field>
            <Field label="N (requests)" name="everyNth" hint="For the two counted choices; 1 = every request.">
              <Input name="everyNth" type="number" min={1} max={100} defaultValue={survey.everyNth} />
              <FieldError name="everyNth" />
            </Field>
            <Field label="Link valid for (days)" name="validDays">
              <Input name="validDays" type="number" min={1} max={90} defaultValue={survey.validDays} />
              <FieldError name="validDays" />
            </Field>
          </div>
          {/* Phase 256: the reference's four survey messages. */}
          <Field label="Welcome message" name="intro" hint="Shown when the survey opens.">
            <Textarea name="intro" rows={2} defaultValue={survey.intro} />
            <FieldError name="intro" />
          </Field>
          <Field label="Thanks message" name="beforeSend" hint="Shown just above the Send button. Leave blank for none.">
            <Textarea name="beforeSend" rows={2} defaultValue={survey.beforeSend} />
            <FieldError name="beforeSend" />
          </Field>
          <Field label="Success message" name="thanks" hint="Shown once the answers are sent.">
            <Textarea name="thanks" rows={2} defaultValue={survey.thanks} />
            <FieldError name="thanks" />
          </Field>
          <Field label="Failure message" name="failure" hint="Shown to someone who already answered. Leave blank for the standard text.">
            <Textarea name="failure" rows={2} defaultValue={survey.failure} />
            <FieldError name="failure" />
          </Field>
        </ActionForm>
      </Card>
    </div>
  );
}
