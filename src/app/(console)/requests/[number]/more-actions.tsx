import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ReminderForm, ReminderList } from "@/components/reminders";
import { ActionsMenu, MenuDisclosure, MenuHeading, MenuItem } from "@/components/screens";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import type { TimerAction } from "@/lib/requests/request-timer";
import { RequestTimerControl } from "./timer-control";
import { follow, mergeInto, startRequestTimerAction, stopRequestTimerAction, trash } from "./actions";
import { addFollowerAction, convertAction, createServiceRequestAction, duplicateAction, emailTechnicianAction, forwardAction, removeFollowerAction, runMenuItemAction, shareAction, unshareAction } from "./tool-actions";

/** The record's "Actions" drop-down: the less frequent request actions, grouped as on the reference. */
export function MoreActions({
  request,
  canEdit,
  canCreate,
  serviceTemplates,
  canDelete,
  following,
  reminders,
  settings,
  timeZone,
  shares,
  followers,
  technicians,
  technicianName,
  menuItems = [],
  announceHref = null,
  timer = null,
  statuses = [],
}: {
  /** Phase 237: Stop timer while the request's clock runs, Start timer while its status stops it. */
  timer?: TimerAction | null;
  /** The statuses a scheduled change may go to (Stop timer's Schedule status change). */
  statuses?: { value: string; label: string }[];
  /** Admin-defined entries that run a custom action (Admin > Custom menu). */
  menuItems?: { id: string; label: string }[];
  /** The request's Announcements tab, for people who may edit it. */
  announceHref?: string | null;
  request: { id: string; number: number; kind: "INCIDENT" | "SERVICE_REQUEST" };
  canEdit: boolean;
  canCreate: boolean;
  /** The active service templates, for "Create service request" on an incident. */
  serviceTemplates?: { value: string; label: string }[];
  /** May move this request to the trash. */
  canDelete: boolean;
  /** The viewer follows this request. */
  following: boolean;
  reminders: Parameters<typeof ReminderList>[0]["rows"];
  settings: Parameters<typeof ReminderList>[0]["settings"];
  timeZone?: string;
  shares: { userId: string; name: string; userType: string }[];
  followers: { userId: string; name: string }[];
  technicians: { value: string; label: string }[];
  /** The assigned technician, when there is one and it is not the viewer. */
  technicianName: string | null;
}) {
  const base = `/requests/${request.number}`;
  return (
    <ActionsMenu>
      {/* Phase 237: the request's own clock, first as on the reference. */}
      {canEdit && timer ? (
        <RequestTimerControl timer={timer} stop={stopRequestTimerAction.bind(null, request.id)} start={startRequestTimerAction.bind(null, request.id)} statuses={statuses} />
      ) : null}
      <MenuItem href={`${base}?compose=note#composer`}>Add note</MenuItem>
      <MenuItem href={`${base}?tab=tasks`}>Add task</MenuItem>
      {/* Phase 237: as the reference's Add Task from Template: the Tasks tab's template form. */}
      {canEdit ? <MenuItem href={`${base}?tab=tasks#task-from-template`}>Add task from template</MenuItem> : null}
      <MenuDisclosure item="reminder" label="Add reminder">
        <ReminderForm requestId={request.id} idPrefix="request-reminder" defaultNote="Follow up" />
        {reminders.length ? (
          <div className="mt-3">
            <ReminderList rows={reminders} settings={settings} timeZone={timeZone} showRequest={false} />
          </div>
        ) : null}
      </MenuDisclosure>
      <MenuItem href={`${base}?tab=worklogs`}>Add worklog</MenuItem>
      {canEdit ? (
        <MenuDisclosure item="share" label="Share">
          <ActionForm action={shareAction.bind(null, request.id)} submitLabel="Share" className="space-y-2">
            <p className="text-xs text-slate-500">People you share with can read this request (requesters see only the public conversation) but cannot act on it.</p>
            <div>
              <span className="block text-sm font-medium text-slate-700">Share with</span>
              <UserPicker name="shareUserId" label="Share with" />
              <FieldError name="shareUserId" />
            </div>
          </ActionForm>
          {shares.length ? (
            <ul className="mt-3 space-y-1 text-sm" aria-label="Shared with">
              {shares.map((s) => (
                <li key={s.userId} className="flex items-center justify-between gap-2">
                  <span>
                    {s.name} <span className="text-xs text-slate-500">({s.userType === "TECHNICIAN" ? "technician" : "requester"})</span>
                  </span>
                  <ConfirmButton action={unshareAction.bind(null, request.id, s.userId)} label="Remove" variant="ghost" ariaLabel={`Stop sharing with ${s.name}`} />
                </li>
              ))}
            </ul>
          ) : null}
        </MenuDisclosure>
      ) : null}
      <ConfirmButton action={follow.bind(null, request.id)} label={following ? "Unfollow" : "Follow"} variant="menu" />
      {canEdit ? (
        <MenuDisclosure item="followers" label="Manage followers">
          <ActionForm action={addFollowerAction.bind(null, request.id)} submitLabel="Add follower" className="space-y-2">
            <p className="text-xs text-slate-500">Followers get the same updates as the assigned technician.</p>
            <Field label="Follower" name="followerId" id="follower-id">
              <Select id="follower-id" name="followerId" options={technicians.filter((t) => !followers.some((f) => f.userId === t.value))} placeholder="— Choose a technician —" />
              <FieldError name="followerId" />
            </Field>
          </ActionForm>
          {followers.length ? (
            <ul className="mt-3 space-y-1 text-sm" aria-label="People following this request">
              {followers.map((f) => (
                <li key={f.userId} className="flex items-center justify-between gap-2">
                  <span>{f.name}</span>
                  <ConfirmButton action={removeFollowerAction.bind(null, request.id, f.userId)} label="Remove" variant="ghost" ariaLabel={`Remove follower ${f.name}`} />
                </li>
              ))}
            </ul>
          ) : null}
        </MenuDisclosure>
      ) : null}
      {canEdit ? (
        <MenuDisclosure item="merge" label="Merge requests">
          <ActionForm action={mergeInto.bind(null, request.id)} submitLabel="Merge" className="space-y-2">
            <Field label="Numbers (comma separated)" name="numbers" hint="They are closed and point to this request.">
              <Input name="numbers" />
              <FieldError name="numbers" />
            </Field>
          </ActionForm>
        </MenuDisclosure>
      ) : null}
      {canCreate ? <ConfirmButton action={duplicateAction.bind(null, request.id)} label="Duplicate" variant="menu" confirm="Create a copy of this request?" /> : null}
      {canCreate && request.kind === "INCIDENT" && serviceTemplates?.length ? (
        <MenuDisclosure item="create-service-request" label="Create service request">
          <ActionForm action={createServiceRequestAction.bind(null, request.id)} submitLabel="Create" className="space-y-2">
            <p className="text-xs text-slate-500">Opens the service request form for this requester; the new request is linked under this incident.</p>
            <Field label="Service template" name="templateId" id="create-sr-template">
              <Select id="create-sr-template" name="templateId" options={serviceTemplates} placeholder="— Select template —" />
              <FieldError name="templateId" />
            </Field>
          </ActionForm>
        </MenuDisclosure>
      ) : null}
      {canDelete ? <ConfirmButton action={trash.bind(null, request.id)} label="Delete" variant="menu" confirm="Move this request to the trash?" /> : null}
      {/* Phase 237: as the reference's Submit for Approval: the Approvals tab, where approvers are chosen. */}
      {canEdit ? <MenuItem href={`${base}?tab=approvals`}>Submit for approval</MenuItem> : null}
      {canEdit ? (
        <ConfirmButton
          action={convertAction.bind(null, request.id)}
          label={request.kind === "INCIDENT" ? "Convert to service request" : "Convert to incident"}
          variant="menu"
          confirm="Convert this request? Its reference changes and its SLA is matched again."
        />
      ) : null}
      {announceHref || canEdit ? (
        <>
          <MenuHeading>Notify</MenuHeading>
          {announceHref ? <MenuItem href={announceHref}>Make an announcement</MenuItem> : null}
          {canEdit ? (
            <MenuDisclosure item="forward" label="Forward">
              <ActionForm action={forwardAction.bind(null, request.id)} submitLabel="Forward" className="space-y-2">
                <p className="text-xs text-slate-500">Forward sends the description and public conversation, never internal notes or files.</p>
                <Field label="Forward to" name="to" id="forward-to">
                  <Input id="forward-to" name="to" placeholder="name@example.com, …" />
                  <FieldError name="to" />
                </Field>
                <Field label="Note to include (optional)" name="note" id="forward-note">
                  <Textarea id="forward-note" name="note" rows={2} />
                </Field>
              </ActionForm>
            </MenuDisclosure>
          ) : null}
          {canEdit && technicianName ? (
            <MenuDisclosure item="email-technician" label="Email the technician">
              <ActionForm action={emailTechnicianAction.bind(null, request.id)} submitLabel="Email technician" className="space-y-2">
                <Field label={`Message to ${technicianName}`} name="message" id="email-tech-message">
                  <Textarea id="email-tech-message" name="message" rows={3} maxLength={5000} />
                  <FieldError name="message" />
                </Field>
              </ActionForm>
            </MenuDisclosure>
          ) : null}
        </>
      ) : null}
      {canEdit && menuItems.length ? (
        <>
          <MenuHeading>Custom</MenuHeading>
          <div role="group" aria-label="Custom actions">
            {menuItems.map((m) => (
              <ConfirmButton key={m.id} action={runMenuItemAction.bind(null, request.id, m.id)} label={m.label} variant="menu" confirm={`Run "${m.label}" on this request?`} />
            ))}
          </div>
        </>
      ) : null}
    </ActionsMenu>
  );
}
