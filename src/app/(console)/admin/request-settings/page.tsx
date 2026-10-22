import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { db } from "@/lib/db";
import { saveSettingsForm } from "./actions";

const STATUS_OPTIONS = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In Progress" },
  { value: "on_hold", label: "On Hold" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
  { value: "canceled", label: "Canceled" },
];

export default async function RequestSettingsPage() {
  await requireAdmin("admin.helpdesk");
  const [requests, closure, approvals, completedStatuses, templates] = await Promise.all([
    getSetting("requests"),
    getSetting("closure"),
    getSetting("approvals"),
    db.status.findMany({ where: { statusType: "COMPLETED", isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.requestTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <div className="space-y-8">
      <PageHeader title="Request settings" description="How requests are numbered, reopened, closed and approved." />

      <Card className="p-5">
        <h2 className="mb-4 font-semibold">General</h2>
        <ActionForm action={saveSettingsForm.bind(null, "requests")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Incident prefix" name="incidentPrefix">
              <Input name="incidentPrefix" defaultValue={requests.incidentPrefix} />
              <FieldError name="incidentPrefix" />
            </Field>
            <Field label="Service request prefix" name="servicePrefix">
              <Input name="servicePrefix" defaultValue={requests.servicePrefix} />
              <FieldError name="servicePrefix" />
            </Field>
          </div>
          <Checkbox name="allowPriorityOverride" label="Let people choose a priority different from the priority matrix" defaultChecked={requests.allowPriorityOverride} />
          <Checkbox name="firstResponseOnPublicNote" label="A public note from a technician counts as the first response" defaultChecked={requests.firstResponseOnPublicNote} />
          <Checkbox name="notePublicByDefault" label="New notes are visible to the requester by default" defaultChecked={requests.notePublicByDefault} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="When the requester replies to an on-hold request, set status to" name="onHoldReplyStatus">
              <Select name="onHoldReplyStatus" options={STATUS_OPTIONS} placeholder="— Leave unchanged —" defaultValue={requests.onHoldReplyStatus ?? ""} />
            </Field>
            <Field label="Reopen completed requests replied to within (days)" name="reopenWithinDays" hint="Later replies raise a new request.">
              <Input name="reopenWithinDays" type="number" min={0} max={90} defaultValue={requests.reopenWithinDays} />
              <FieldError name="reopenWithinDays" />
            </Field>
            <Field label="Reopen with status" name="reopenStatus">
              <Select name="reopenStatus" options={STATUS_OPTIONS.slice(0, 3)} defaultValue={requests.reopenStatus} />
            </Field>
          </div>
          <fieldset className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Replies reopen requests in these statuses</legend>
            <p className="mb-2 text-xs text-slate-500">None ticked: any completed status except Canceled. Replies to other completed requests raise a new request.</p>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {completedStatuses.map((st) => (
                <Checkbox key={st.id} name="reopenFromStatusIds" value={st.id} label={st.name} defaultChecked={requests.reopenFromStatusIds.includes(st.id)} />
              ))}
            </div>
          </fieldset>
          <Checkbox name="createFromEmail" label="Create new requests from incoming email" defaultChecked={requests.createFromEmail} />
          <Checkbox name="acceptUnknownSenders" label="Accept email from unknown senders (a requester account is created without sign-in)" defaultChecked={requests.acceptUnknownSenders} />
          <div className="rounded-md border border-slate-200 p-3">
            <Checkbox name="emailCommands" label="Let technicians set fields by email (email commands)" defaultChecked={requests.emailCommands} />
            <p className="mt-1 text-xs text-slate-500">
              When the subject contains the marker, lines such as {requests.emailCommandDelimiter}Priority=High{requests.emailCommandDelimiter} set fields, with the sender&apos;s own
              permissions. Only turn this on when your mailbox rejects mail that fails sender checks (SPF, DKIM, DMARC): a forged sender could otherwise change requests.
            </p>
            <div className="mt-2 grid gap-4 sm:grid-cols-2">
              <Field label="Subject marker" name="emailCommandMarker">
                <Input name="emailCommandMarker" defaultValue={requests.emailCommandMarker} maxLength={20} />
                <FieldError name="emailCommandMarker" />
              </Field>
              <Field label="Command delimiter" name="emailCommandDelimiter">
                <Input name="emailCommandDelimiter" defaultValue={requests.emailCommandDelimiter} maxLength={5} />
                <FieldError name="emailCommandDelimiter" />
              </Field>
            </div>
          </div>
          <div className="mt-6 space-y-3 border-t border-sd-border pt-4">
            <h3 className="text-sm font-semibold">Status changes and worklogs</h3>
            <Field label="Ask for a reason when the status changes" name="statusChangeReason">
              <Select
                name="statusChangeReason"
                defaultValue={requests.statusChangeReason}
                options={[
                  { value: "NONE", label: "Never" },
                  { value: "ON_HOLD", label: "To an on-hold status (one that stops the timer)" },
                  { value: "ANY", label: "To any status" },
                ]}
              />
            </Field>
            <Checkbox name="statusReasonRequired" label="The reason is mandatory" defaultChecked={requests.statusReasonRequired} />
            <Checkbox name="blockWorklogOnClosed" label="Prevent adding worklogs to closed requests, problems, changes, releases and projects" defaultChecked={requests.blockWorklogOnClosed} />
          </div>
        </ActionForm>
      </Card>

      <Card className="p-5">
        <h2 className="mb-1 font-semibold">Closing requests</h2>
        <p className="mb-4 text-xs text-slate-500">
          More rules (mandatory fields, checklists, acknowledgement, closing when tasks finish) are under <a href="/admin/closure-rules" className="text-indigo-700 hover:underline">Closure rules</a>.
        </p>
        <ActionForm action={saveSettingsForm.bind(null, "closure")}>
          <Checkbox name="requireResolution" label="Require a resolution before resolving or closing" defaultChecked={closure.requireResolution} />
          <Checkbox name="requireClosureCode" label="Require a closure code when closing" defaultChecked={closure.requireClosureCode} />
          <Checkbox name="requireCategory" label="Require a category when closing" defaultChecked={closure.requireCategory} />
          <Checkbox name="requireTasksClosed" label="All tasks must be completed or canceled first" defaultChecked={closure.requireTasksClosed} />
          <Field label="Close resolved requests automatically after (days, 0 = never)" name="autoCloseResolvedAfterDays">
            <Input name="autoCloseResolvedAfterDays" type="number" min={0} max={90} defaultValue={closure.autoCloseResolvedAfterDays} className="w-32" />
            <FieldError name="autoCloseResolvedAfterDays" />
          </Field>
          <Field label="Archive closed requests after (days, 0 = never)" name="archiveClosedAfterDays" hint="Archived requests leave the working lists and become read-only. Find them under Archived requests; they can be restored.">
            <Input name="archiveClosedAfterDays" type="number" min={0} max={3650} defaultValue={closure.archiveClosedAfterDays} className="w-32" />
            <FieldError name="archiveClosedAfterDays" />
          </Field>
          <Field label="Count the archive days from" name="archiveBy">
            <Select name="archiveBy" options={[{ value: "closed", label: "When the request was closed" }, { value: "created", label: "When the request was raised" }]} defaultValue={closure.archiveBy} />
          </Field>
          <fieldset className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Archive requests in these statuses</legend>
            <p className="mb-2 text-xs text-slate-500">None ticked: every completed status.</p>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {completedStatuses.map((st) => (
                <Checkbox key={st.id} name="archiveStatusIds" value={st.id} label={st.name} defaultChecked={closure.archiveStatusIds.includes(st.id)} />
              ))}
            </div>
          </fieldset>
          <fieldset className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Never archive requests from these templates</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {templates.map((t) => (
                <Checkbox key={t.id} name="archiveExcludeTemplateIds" value={t.id} label={t.name} defaultChecked={closure.archiveExcludeTemplateIds.includes(t.id)} />
              ))}
            </div>
          </fieldset>
        </ActionForm>
      </Card>

      <Card className="p-5">
        <h2 className="mb-4 font-semibold">Approvals</h2>
        <ActionForm action={saveSettingsForm.bind(null, "approvals")}>
          <Checkbox name="requireComments" label="Approvers must add a comment" defaultChecked={approvals.requireComments} />
          <Checkbox name="notifyOtherApprovers" label="Tell the other approvers of a stage when one of them acts" defaultChecked={approvals.notifyOtherApprovers} />
          <Checkbox name="autoApproveRequester" label="Approve automatically when the approver is the requester" defaultChecked={approvals.autoApproveRequester} />
          <Checkbox name="autoApproveTechnician" label="Approve automatically when the approver is the assigned technician" defaultChecked={approvals.autoApproveTechnician} />
          <Checkbox name="autoApproveEarlier" label="Approve automatically when the same approver approved an earlier stage" defaultChecked={approvals.autoApproveEarlier} />
          <Checkbox name="restartOnResourceUpdate" label="Restart the approval of a service request after its resources are updated" defaultChecked={approvals.restartOnResourceUpdate} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Remind pending approvers daily for (days, 0 = never)" name="reminderDays">
              <Input name="reminderDays" type="number" min={0} max={9} defaultValue={approvals.reminderDays} className="w-28" />
              <FieldError name="reminderDays" />
            </Field>
            <Field label="Reminder hour (0-23)" name="reminderHour">
              <Input name="reminderHour" type="number" min={0} max={23} defaultValue={approvals.reminderHour} className="w-28" />
              <FieldError name="reminderHour" />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="While waiting for approval" name="pendingStatus">
              <Select name="pendingStatus" options={STATUS_OPTIONS} placeholder="— Leave unchanged —" defaultValue={approvals.pendingStatus ?? ""} />
            </Field>
            <Field label="When approved" name="approvedStatus">
              <Select name="approvedStatus" options={STATUS_OPTIONS} placeholder="— Leave unchanged —" defaultValue={approvals.approvedStatus ?? ""} />
            </Field>
            <Field label="When rejected" name="rejectedStatus">
              <Select name="rejectedStatus" options={STATUS_OPTIONS} placeholder="— Leave unchanged —" defaultValue={approvals.rejectedStatus ?? ""} />
            </Field>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
