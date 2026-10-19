import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ReminderForm, ReminderList } from "@/components/reminders";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import { addFollowerAction, convertAction, duplicateAction, emailTechnicianAction, forwardAction, removeFollowerAction, runMenuItemAction, shareAction, unshareAction } from "./tool-actions";

/** Less frequent request actions, folded into one menu so the header stays short. */
export function MoreActions({
  request,
  canEdit,
  canCreate,
  reminders,
  settings,
  timeZone,
  shares,
  followers,
  technicians,
  technicianName,
  menuItems = [],
  announceHref = null,
}: {
  /** Admin-defined entries that run a custom action (Admin > Custom menu). */
  menuItems?: { id: string; label: string }[];
  /** For people who manage the portal: a new announcement pre-filled from this request. */
  announceHref?: string | null;
  request: { id: string; number: number; kind: "INCIDENT" | "SERVICE_REQUEST" };
  canEdit: boolean;
  canCreate: boolean;
  reminders: Parameters<typeof ReminderList>[0]["rows"];
  settings: Parameters<typeof ReminderList>[0]["settings"];
  timeZone?: string;
  shares: { userId: string; name: string; userType: string }[];
  followers: { userId: string; name: string }[];
  technicians: { value: string; label: string }[];
  /** The assigned technician, when there is one and it is not the viewer. */
  technicianName: string | null;
}) {
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
        More actions{reminders.length ? ` · ${reminders.length} reminder${reminders.length === 1 ? "" : "s"}` : ""}
      </summary>
      <div className="absolute right-0 z-20 mt-1 max-h-[80vh] w-[min(20rem,calc(100vw-2rem))] space-y-3 overflow-y-auto rounded-md border border-slate-200 bg-white p-3 shadow-lg">
        <div className="flex flex-wrap gap-2">
          <Link href={`/print/requests/${request.number}`} target="_blank" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
            Print
          </Link>
          {announceHref ? (
            <Link href={announceHref} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
              Make announcement
            </Link>
          ) : null}
          {canCreate ? <ConfirmButton action={duplicateAction.bind(null, request.id)} label="Duplicate" confirm="Create a copy of this request?" /> : null}
          {canEdit ? (
            <ConfirmButton
              action={convertAction.bind(null, request.id)}
              label={request.kind === "INCIDENT" ? "Convert to service request" : "Convert to incident"}
              confirm="Convert this request? Its reference changes and its SLA is matched again."
            />
          ) : null}
        </div>
        {canEdit && menuItems.length ? (
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3" aria-label="Custom actions">
            {menuItems.map((m) => (
              <ConfirmButton key={m.id} action={runMenuItemAction.bind(null, request.id, m.id)} label={m.label} confirm={`Run "${m.label}" on this request?`} />
            ))}
          </div>
        ) : null}
        {canEdit ? (
          <ActionForm action={forwardAction.bind(null, request.id)} submitLabel="Forward" className="space-y-2 border-t border-slate-100 pt-3">
            <p className="text-xs text-slate-500">Forward sends the description and public conversation, never internal notes or files.</p>
            <Field label="Forward to" name="to" id="forward-to">
              <Input id="forward-to" name="to" placeholder="name@example.com, …" />
              <FieldError name="to" />
            </Field>
            <Field label="Note to include (optional)" name="note" id="forward-note">
              <Textarea id="forward-note" name="note" rows={2} />
            </Field>
          </ActionForm>
        ) : null}
        {canEdit ? (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <ActionForm action={shareAction.bind(null, request.id)} submitLabel="Share" className="space-y-2">
              <p className="text-xs text-slate-500">People you share with can read this request (requesters see only the public conversation) but cannot act on it.</p>
              <div>
                <span className="block text-sm font-medium text-slate-700">Share with</span>
                <UserPicker name="shareUserId" label="Share with" />
                <FieldError name="shareUserId" />
              </div>
            </ActionForm>
            {shares.length ? (
              <ul className="space-y-1 text-sm" aria-label="Shared with">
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
          </div>
        ) : null}
        {canEdit ? (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <ActionForm action={addFollowerAction.bind(null, request.id)} submitLabel="Add follower" className="space-y-2">
              <p className="text-xs text-slate-500">Followers get the same updates as the assigned technician.</p>
              <Field label="Follower" name="followerId" id="follower-id">
                <Select id="follower-id" name="followerId" options={technicians.filter((t) => !followers.some((f) => f.userId === t.value))} placeholder="— Choose a technician —" />
                <FieldError name="followerId" />
              </Field>
            </ActionForm>
            {followers.length ? (
              <ul className="space-y-1 text-sm" aria-label="People following this request">
                {followers.map((f) => (
                  <li key={f.userId} className="flex items-center justify-between gap-2">
                    <span>{f.name}</span>
                    <ConfirmButton action={removeFollowerAction.bind(null, request.id, f.userId)} label="Remove" variant="ghost" ariaLabel={`Remove follower ${f.name}`} />
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {canEdit && technicianName ? (
          <ActionForm action={emailTechnicianAction.bind(null, request.id)} submitLabel="Email technician" className="space-y-2 border-t border-slate-100 pt-3">
            <Field label={`Message to ${technicianName}`} name="message" id="email-tech-message">
              <Textarea id="email-tech-message" name="message" rows={3} maxLength={5000} />
              <FieldError name="message" />
            </Field>
          </ActionForm>
        ) : null}
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <ReminderForm requestId={request.id} idPrefix="request-reminder" defaultNote="Follow up" />
          {reminders.length ? <ReminderList rows={reminders} settings={settings} timeZone={timeZone} showRequest={false} /> : null}
        </div>
      </div>
    </details>
  );
}
