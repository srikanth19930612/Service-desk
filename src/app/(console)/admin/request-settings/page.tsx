import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { db } from "@/lib/db";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { saveNextRequestNumber, saveSettingsForm } from "./actions";
import { CriteriaEditor } from "@/components/criteria-editor";
import { criteriaCustomFields } from "@/lib/requests/criteria-fields";
import { loadRequestOptions } from "@/lib/requests/options";
import { withChosenValues } from "@/lib/requests/criteria-chosen";
import { lowestNext, MAX_REQUEST_NUMBER } from "@/lib/requests/request-numbering";
import { requestNumbering } from "@/lib/requests/request-numbering-data";
import { REMINDER_MINUTES, REMINDER_WAIT_DAYS } from "@/lib/requests/approval-reminder-time";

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
  const requestOptions = await loadRequestOptions();
  const [requests, closure, approvals] = await Promise.all([getSetting("requests"), getSetting("closure"), getSetting("approvals")]);
  // Phase 284: choices already made stay listed (marked when switched off), so a save keeps them.
  const pick = { id: true, name: true, isActive: true } as const;
  const [completedStatuses, templates, onHoldStatuses, numbering] = await Promise.all([
    db.status.findMany({ where: { AND: [{ statusType: "COMPLETED" }, listedOrChosen({ isActive: true }, closure.archiveStatusIds)] }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: pick }),
    db.requestTemplate.findMany({ where: listedOrChosen({ isActive: true }, closure.archiveExcludeTemplateIds), orderBy: { name: "asc" }, select: pick }),
    // On-hold statuses: those that stop the timer and do not complete the request.
    db.status.findMany({ where: listedOrChosen({ stopTimer: true, statusType: { not: "COMPLETED" as const }, isActive: true }, requests.onHoldReplyStatusIds), orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: pick }),
    requestNumbering(),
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
          <Checkbox name="quickIncident" label="Enable 'Quick incident' for technicians (a short incident form in the New menu, Alt+Q)" defaultChecked={requests.quickIncident} />
          <Checkbox name="technicianRequesters" label="Include technicians in the list of requesters when creating or editing requests" defaultChecked={requests.technicianRequesters} />
          <fieldset className="space-y-1.5 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">While creating a service request</legend>
            <div role="radiogroup" aria-label="Service request SLA" className="space-y-1.5 text-[0.8667rem] text-slate-700">
              <label className="flex items-center gap-2">
                <input type="radio" name="srSlaMode" value="CONDITION" defaultChecked={requests.srSlaMode === "CONDITION"} /> Use condition based SLAs
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="srSlaMode" value="USER" defaultChecked={requests.srSlaMode === "USER"} /> Use the SLA selected by the user
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="srSlaMode" value="BOTH" defaultChecked={requests.srSlaMode === "BOTH"} /> Use both the user&apos;s SLA and condition based SLAs
              </label>
            </div>
            <Checkbox name="srSlaConditionWins" label="When both apply and differ, the condition based SLA wins over the user's" defaultChecked={requests.srSlaConditionWins} />
          </fieldset>
          <Checkbox name="openOnConversations" label="Show the Conversations tab when opening a request (otherwise Details)" defaultChecked={requests.openOnConversations} />
          <fieldset className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Configure technician availability</legend>
            <div role="radiogroup" aria-label="Technician availability" className="space-y-1.5 text-[0.8667rem] text-slate-700">
              <label className="flex items-center gap-2">
                <input type="radio" name="availabilityMode" value="TECHNICIAN" defaultChecked={requests.availabilityMode === "TECHNICIAN"} /> Set by technician (their own mark in the account menu)
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="availabilityMode" value="SYSTEM" defaultChecked={requests.availabilityMode === "SYSTEM"} /> Set by system (from leave)
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="availabilityMode" value="BOTH" defaultChecked={requests.availabilityMode === "BOTH"} /> Set by system, but technician can modify
              </label>
            </div>
            <p className="mt-1.5 text-xs text-slate-500">Auto-assign skips unavailable technicians when it considers availability.</p>
          </fieldset>
          <fieldset className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Set the first response time of a request</legend>
            <Checkbox name="firstResponseOnPublicNote" label="When a technician adds a note visible to the requester" defaultChecked={requests.firstResponseOnPublicNote} />
            <Checkbox name="firstResponseOnEmailReply" label="When a technician replies from an email client" defaultChecked={requests.firstResponseOnEmailReply} />
          </fieldset>
          <fieldset className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">New notes start with</legend>
            <Checkbox name="notePublicByDefault" label="Show note to requester" defaultChecked={requests.notePublicByDefault} />
            <Checkbox name="noteEmailTechnician" label="Email the technician of the note" defaultChecked={requests.noteEmailTechnician} />
          </fieldset>
          <Checkbox name="oneMailThread" label="Keep all emails about a request in one email conversation, from the first to the closing one (they share one subject)" defaultChecked={requests.oneMailThread} />
          <Checkbox name="voiceTyping" label="Technicians may speak replies and notes (Chrome and Edge may send the sound to their maker to turn it into text)" defaultChecked={requests.voiceTyping} />
          <Checkbox name="spotEdit" label="Change properties in place on the request page (otherwise only through Edit)" defaultChecked={requests.spotEdit} />

          <div className="mt-6 space-y-3 border-t border-sd-border pt-4">
            <h3 className="text-sm font-semibold">Request reopen settings</h3>
            <fieldset className="space-y-2 rounded-md border border-slate-200 p-3">
              <legend className="px-1 text-sm font-medium text-slate-700">Replies to on-hold requests</legend>
              <Field label="When the requester replies to an on-hold request, set status to" name="onHoldReplyStatus">
                <Select name="onHoldReplyStatus" options={STATUS_OPTIONS} placeholder="— Leave unchanged —" defaultValue={requests.onHoldReplyStatus ?? ""} className="max-w-xs" />
              </Field>
              <p className="text-xs text-slate-500">From these on-hold statuses (none ticked: any of them):</p>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                {onHoldStatuses.map((st) => (
                  <Checkbox key={st.id} name="onHoldReplyStatusIds" value={st.id} label={choiceLabel(st.name, st.isActive)} defaultChecked={requests.onHoldReplyStatusIds.includes(st.id)} />
                ))}
              </div>
              <Checkbox name="onHoldTechnicianReply" label="Technicians' email replies move the request too" defaultChecked={requests.onHoldTechnicianReply} />
            </fieldset>
            <fieldset className="space-y-2 rounded-md border border-slate-200 p-3">
              <legend className="px-1 text-sm font-medium text-slate-700">Replies to completed requests</legend>
              <p className="text-xs text-slate-500">When the requester replies to a request in one of these statuses (none ticked: any completed status except Canceled):</p>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                {completedStatuses.map((st) => (
                  <Checkbox key={st.id} name="reopenFromStatusIds" value={st.id} label={st.name} defaultChecked={requests.reopenFromStatusIds.includes(st.id)} />
                ))}
              </div>
              <div role="radiogroup" aria-label="What a reply to a completed request does" className="space-y-1.5 text-[0.8667rem] text-slate-700">
                <label className="flex items-center gap-2">
                  <input type="radio" name="reopenMode" value="ALWAYS" defaultChecked={requests.reopenMode === "ALWAYS"} /> Reopen it
                </label>
                <label className="flex flex-wrap items-center gap-2">
                  <input type="radio" name="reopenMode" value="WITHIN_DAYS" defaultChecked={requests.reopenMode === "WITHIN_DAYS"} /> Reopen it if replied within
                  <Input name="reopenWithinHours" type="number" min={0} max={2160} defaultValue={requests.reopenWithinHours} aria-label="Reopen within (hours)" className="w-20" />
                  hours of closing; a later reply raises a new request linked to it
                </label>
                <FieldError name="reopenWithinHours" />
                <p className="pl-6 text-xs text-slate-500">
                  24 is one day, 48 is two days. The time starts when the request is closed. A request that is resolved but not yet closed is always reopened by a reply.
                </p>
                <label className="flex items-center gap-2">
                  <input type="radio" name="reopenMode" value="CONVERSATION" defaultChecked={requests.reopenMode === "CONVERSATION"} /> Add it to the conversation and tell the technician
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="reopenMode" value="NEW_REQUEST" defaultChecked={requests.reopenMode === "NEW_REQUEST"} /> Raise a new request linked to it
                </label>
              </div>
              <Field label="Reopen with status" name="reopenStatus">
                <Select name="reopenStatus" options={STATUS_OPTIONS.slice(0, 3)} defaultValue={requests.reopenStatus} className="max-w-xs" />
              </Field>
              <p className="pt-1 text-xs font-medium text-slate-700">For the other completed statuses</p>
              <div role="radiogroup" aria-label="What a reply to the other completed statuses does" className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[0.8667rem] text-slate-700">
                <label className="flex items-center gap-2">
                  <input type="radio" name="reopenOtherMode" value="REOPEN" defaultChecked={requests.reopenOtherMode === "REOPEN"} /> Reopen it with status
                </label>
                <Select name="reopenOtherStatus" aria-label="Reopen the other completed statuses with" options={STATUS_OPTIONS.slice(0, 3)} defaultValue={requests.reopenOtherStatus} className="max-w-[10rem]" />
                <label className="flex items-center gap-2">
                  <input type="radio" name="reopenOtherMode" value="CONVERSATION" defaultChecked={requests.reopenOtherMode === "CONVERSATION"} /> Add it to the conversation
                </label>
              </div>
              <Checkbox name="technicianEmailReopen" label="Technicians' email replies reopen requests too" defaultChecked={requests.technicianEmailReopen} />
            </fieldset>
          </div>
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
            <Checkbox
              name="worklogIncludeNonOperational"
              label="Include non-operational hours in the time spent on new worklogs (Log time starts ticked) and in the time a worklog timer logs"
              defaultChecked={requests.worklogIncludeNonOperational}
            />
            <Checkbox name="worklogAutoStart" label="Start the worklog timer when the technician opens their request" defaultChecked={requests.worklogAutoStart} />
          </div>
        </ActionForm>
      </Card>

      <Card className="p-5">
        <h2 className="mb-1 font-semibold">Request numbers</h2>
        <p className="mb-4 text-xs text-slate-500">
          Incidents and service requests share one sequence. The next request will be number {numbering.next}
          {numbering.highestUsed ? `; the highest number used so far is ${numbering.highestUsed}` : ""}. Numbers only move forward, so none is used twice.
        </p>
        <ActionForm action={saveNextRequestNumber} submitLabel="Set next number" className="flex flex-wrap items-end gap-3">
          <Field label="Next request number" name="nextNumber" hint={`${lowestNext(numbering.next, numbering.highestUsed)} or higher.`}>
            {/* No min: a lower number reaches the server, which says why it is refused. */}
            <Input name="nextNumber" type="number" max={MAX_REQUEST_NUMBER} step={1} required defaultValue={numbering.next} className="w-40" />
            <FieldError name="nextNumber" />
          </Field>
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
                <Checkbox key={st.id} name="archiveStatusIds" value={st.id} label={choiceLabel(st.name, st.isActive)} defaultChecked={closure.archiveStatusIds.includes(st.id)} />
              ))}
            </div>
          </fieldset>
          <fieldset className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Never archive requests from these templates</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {templates.map((t) => (
                <Checkbox key={t.id} name="archiveExcludeTemplateIds" value={t.id} label={choiceLabel(t.name, t.isActive)} defaultChecked={closure.archiveExcludeTemplateIds.includes(t.id)} />
              ))}
            </div>
          </fieldset>
          <fieldset className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Exclude requests: those matching these conditions are never archived</legend>
            <CriteriaEditor name="archiveExcludeCriteria" initial={closure.archiveExcludeCriteria} options={await withChosenValues(requestOptions, closure.archiveExcludeCriteria)} customFields={await criteriaCustomFields()} />
            <FieldError name="archiveExcludeCriteria" />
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
          {/* Phase 251: the reference's Approval Reminder Settings. */}
          <fieldset className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Approval reminders</legend>
            <p className="mb-3 text-xs text-slate-500">
              Operational days are working days that are not holidays in the calendar of the request&apos;s site, and the time is that site&apos;s time.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Remind pending approvers on this many consecutive operational days (0 = never)" name="reminderDays">
                <Input name="reminderDays" type="number" min={0} max={9} defaultValue={approvals.reminderDays} className="w-28" />
                <FieldError name="reminderDays" />
              </Field>
              <Field label="When no action is taken for more than (operational days)" name="reminderWaitDays">
                <Select name="reminderWaitDays" options={REMINDER_WAIT_DAYS.map((d) => ({ value: String(d), label: String(d) }))} defaultValue={String(approvals.reminderWaitDays)} className="w-28" />
                <FieldError name="reminderWaitDays" />
              </Field>
              <Field label="Reminder hour" name="reminderHour">
                <Select name="reminderHour" options={Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: String(h).padStart(2, "0") }))} defaultValue={String(approvals.reminderHour)} className="w-28" />
                <FieldError name="reminderHour" />
              </Field>
              <Field label="Reminder minute" name="reminderMinute">
                <Select name="reminderMinute" options={REMINDER_MINUTES.map((m) => ({ value: String(m), label: String(m).padStart(2, "0") }))} defaultValue={String(approvals.reminderMinute)} className="w-28" />
                <FieldError name="reminderMinute" />
              </Field>
            </div>
          </fieldset>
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
